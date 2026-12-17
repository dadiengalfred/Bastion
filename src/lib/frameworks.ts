// Works out what kind of project a repository is and writes a Dockerfile for it.
// Pure (reads through the `Tree` it is given), so detection is unit-tested without Docker or git.

export type Tree = {
  read(path: string): string | null;
  has(path: string): boolean;
  list(dir: string): string[];
};

export type Overrides = { install?: string | null; build?: string | null; start?: string | null };

export type Plan = {
  framework: Framework;
  label: string;
  port: number;
  /** null when the repository brings its own Dockerfile. */
  dockerfile: string | null;
  /** Extra files written next to the generated Dockerfile (e.g. an nginx config). */
  files?: Record<string, string>;
  notes: string[];
};

export const FRAMEWORKS = {
  dockerfile: "Dockerfile",
  nextjs: "Next.js",
  nuxt: "Nuxt",
  sveltekit: "SvelteKit",
  vite: "Static site (Vite, React, Vue, Astro…)",
  node: "Node.js / TypeScript",
  laravel: "Laravel",
  codeigniter: "CodeIgniter 4",
  codeigniter3: "CodeIgniter 3",
  php: "PHP",
  django: "Django",
  fastapi: "FastAPI",
  flask: "Flask",
  python: "Python",
  go: "Go",
  rust: "Rust",
  hardhat: "Solidity (Hardhat)",
  foundry: "Solidity (Foundry)",
  static: "HTML / CSS",
} as const;
export type Framework = keyof typeof FRAMEWORKS;

type PackageJson = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  packageManager?: string;
  main?: string;
};

function readJson<T>(tree: Tree, path: string): T | null {
  const text = tree.read(path);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const sh = (cmd: string) => JSON.stringify(["sh", "-c", cmd]);

// With no database connected Laravel's defaults point at database/database.sqlite (sessions,
// cache and queue all use it), which isn't in Git, so create it. Migrations run on every start;
// a failure is logged and the app still comes up so its own error page can explain.
const LARAVEL_START = [
  'if [ "${DB_CONNECTION:-sqlite}" = sqlite ]; then mkdir -p database && touch database/database.sqlite; fi',
  "php artisan package:discover --ansi || true",
  'php artisan migrate --force --no-interaction || echo "Bastion: migrations failed; check the database variables."',
  "php artisan storage:link || true",
  "chown -R www-data:www-data storage bootstrap/cache database 2>/dev/null || true",
  "exec apache2-foreground",
].join("; ");

// --- CodeIgniter ---------------------------------------------------------------------------------

// CodeIgniter 4 reads its config overrides from $_ENV/$_SERVER (app_baseURL, database_default_*);
// set variables_order explicitly so container variables always reach $_ENV.
const PHP_ENV_INI = `RUN echo 'variables_order = "EGPCS"' > /usr/local/etc/php/conf.d/bastion-env.ini`;
const FORWARDED_HTTPS = `RUN echo 'SetEnvIf X-Forwarded-Proto "^https$" HTTPS=on' > /etc/apache2/conf-enabled/forwarded-https.conf`;

// Migrations run on every start, like Laravel; a failure is logged and the app still comes up.
const CI4_START = [
  "mkdir -p writable/cache writable/logs writable/session writable/uploads writable/debugbar",
  'php spark migrate --all || echo "Bastion: migrations failed; check the database variables."',
  "chown -R www-data:www-data writable 2>/dev/null || true",
  "exec apache2-foreground",
].join("; ");

function codeigniter4(o: Overrides): string {
  return [
    // 8.3 runs every CodeIgniter 4 release from 4.4 on; 8.4 needs 4.5+.
    "FROM php:8.3-apache",
    "RUN apt-get update && apt-get install -y --no-install-recommends git unzip libzip-dev libpng-dev libpq-dev libicu-dev \\",
    "  && docker-php-ext-install intl mysqli pdo_mysql pgsql pdo_pgsql zip gd opcache && a2enmod rewrite \\",
    "  && rm -rf /var/lib/apt/lists/*",
    FORWARDED_HTTPS,
    PHP_ENV_INI,
    "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer",
    "ENV APACHE_DOCUMENT_ROOT=/var/www/html/public COMPOSER_ALLOW_SUPERUSER=1 CI_ENVIRONMENT=production",
    "RUN sed -ri 's!/var/www/html!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/sites-available/*.conf \\",
    "  && sed -ri 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf",
    "WORKDIR /var/www/html",
    "COPY . .",
    `RUN ${o.install ?? "composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader"}`,
    o.build ? `RUN ${o.build}` : "",
    "RUN mkdir -p writable && chown -R www-data:www-data writable",
    "EXPOSE 80",
    `CMD ${sh(o.start ?? CI4_START)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function codeigniter3(tree: Tree, o: Overrides): string {
  return [
    // CodeIgniter 3 predates PHP 8.3's deprecations; 8.2 is the newest it runs on cleanly.
    "FROM php:8.2-apache",
    "RUN apt-get update && apt-get install -y --no-install-recommends libzip-dev libpng-dev libpq-dev \\",
    "  && docker-php-ext-install mysqli pdo_mysql pgsql zip gd opcache && a2enmod rewrite \\",
    "  && rm -rf /var/lib/apt/lists/*",
    FORWARDED_HTTPS,
    PHP_ENV_INI,
    "RUN sed -ri 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf",
    "WORKDIR /var/www/html",
    "COPY . .",
    tree.has("composer.json") ? "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer" : "",
    tree.has("composer.json")
      ? `RUN ${o.install ?? "COMPOSER_ALLOW_SUPERUSER=1 composer install --no-dev --no-interaction --prefer-dist"}`
      : "",
    o.build ? `RUN ${o.build}` : "",
    "RUN mkdir -p application/cache application/logs && chown -R www-data:www-data application/cache application/logs",
    "EXPOSE 80",
    o.start ? `CMD ${sh(o.start)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// --- Node ----------------------------------------------------------------------------------------

type Pm = { name: "npm" | "pnpm" | "yarn" | "bun"; install: string; run: (script: string) => string; image: string };

function packageManager(tree: Tree, pkg: PackageJson): Pm {
  const declared = pkg.packageManager?.split("@")[0];
  if (declared === "bun" || tree.has("bun.lockb") || tree.has("bun.lock"))
    return { name: "bun", install: "bun install", run: (s) => `bun run ${s}`, image: "oven/bun:1" };
  if (declared === "pnpm" || tree.has("pnpm-lock.yaml"))
    return {
      name: "pnpm",
      install: "corepack enable && pnpm install --frozen-lockfile || pnpm install",
      run: (s) => `pnpm run ${s}`,
      image: "node:22-alpine",
    };
  if (declared === "yarn" || tree.has("yarn.lock"))
    return {
      name: "yarn",
      install: "corepack enable && yarn install --frozen-lockfile || yarn install",
      run: (s) => `yarn ${s}`,
      image: "node:22-alpine",
    };
  return {
    name: "npm",
    install: tree.has("package-lock.json") ? "npm ci" : "npm install",
    run: (s) => `npm run ${s}`,
    image: "node:22-alpine",
  };
}

function nodeApp(pm: Pm, o: Overrides, opts: { build: string | null; start: string; port: number }): string {
  const build = o.build ?? opts.build;
  return [
    `FROM ${pm.image}`,
    "WORKDIR /app",
    "COPY . .",
    `RUN ${o.install ?? pm.install}`,
    build ? `RUN ${build}` : "",
    "ENV NODE_ENV=production HOSTNAME=0.0.0.0",
    `ENV PORT=${opts.port}`,
    `EXPOSE ${opts.port}`,
    `CMD ${sh(o.start ?? opts.start)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const NGINX_SPA = String.raw`server {
  listen 80;
  root /usr/share/nginx/html;
  index index.html;
  location / { try_files $uri $uri/ $uri.html /index.html; }
}`;

function staticBuild(pm: Pm, o: Overrides, buildScript: string, outDir: string): string {
  return [
    `FROM ${pm.image} AS build`,
    "WORKDIR /app",
    "COPY . .",
    `RUN ${o.install ?? pm.install}`,
    `RUN ${o.build ?? buildScript}`,
    "FROM nginx:1.27-alpine",
    "COPY bastion-nginx.conf /etc/nginx/conf.d/default.conf",
    `COPY --from=build /app/${outDir} /usr/share/nginx/html`,
    "EXPOSE 80",
  ].join("\n");
}

function staticOutDir(tree: Tree, deps: Record<string, string>): string {
  if (deps["react-scripts"]) return "build";
  if (deps["@angular/core"]) {
    const angular = readJson<{ projects?: Record<string, unknown> }>(tree, "angular.json");
    const name = Object.keys(angular?.projects ?? {})[0];
    return name ? `dist/${name}/browser` : "dist";
  }
  return "dist";
}

// --- Python --------------------------------------------------------------------------------------

function pythonInstall(tree: Tree): string {
  if (tree.has("requirements.txt")) return "pip install --no-cache-dir -r requirements.txt";
  if (tree.has("pyproject.toml")) return "pip install --no-cache-dir .";
  return "true";
}

function pythonApp(tree: Tree, o: Overrides, start: string, extraPkgs: string): string {
  return [
    "FROM python:3.12-slim",
    "WORKDIR /app",
    "ENV PYTHONUNBUFFERED=1 PORT=8000",
    "COPY . .",
    `RUN ${o.install ?? pythonInstall(tree)} && pip install --no-cache-dir ${extraPkgs}`,
    o.build ? `RUN ${o.build}` : "",
    "EXPOSE 8000",
    `CMD ${sh(o.start ?? start)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function pythonDeps(tree: Tree): string {
  return `${tree.read("requirements.txt") ?? ""}\n${tree.read("pyproject.toml") ?? ""}`.toLowerCase();
}

/** The module that holds `app = FastAPI()` / `app = Flask(...)`, e.g. "main" or "app". */
function pythonModule(tree: Tree, marker: string): string {
  const candidates = ["main.py", "app.py", "server.py", "api.py", "app/main.py", "src/main.py"];
  const found = candidates.find((f) => tree.read(f)?.includes(marker)) ?? candidates.find((f) => tree.has(f));
  return (found ?? "main.py").replace(/\.py$/, "").replaceAll("/", ".");
}

// --- Detection -----------------------------------------------------------------------------------

export function detect(tree: Tree, o: Overrides = {}): Plan {
  const notes: string[] = [];
  const pkg = readJson<PackageJson>(tree, "package.json");
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const scripts = pkg?.scripts ?? {};

  if (tree.has("Dockerfile")) {
    const expose = tree.read("Dockerfile")?.match(/^\s*EXPOSE\s+(\d+)/im)?.[1];
    return {
      framework: "dockerfile",
      label: FRAMEWORKS.dockerfile,
      port: expose ? Number(expose) : 3000,
      dockerfile: null,
      notes: expose ? [] : ["The Dockerfile has no EXPOSE line, so port 3000 is assumed. Change it in settings."],
    };
  }

  // Smart-contract projects are Node projects too, so they're checked first.
  if (tree.has("foundry.toml")) {
    return {
      framework: "foundry",
      label: FRAMEWORKS.foundry,
      port: 8545,
      notes: ["Compiles your contracts with forge and runs a local Anvil chain on port 8545 (chain id 31337)."],
      dockerfile: [
        "FROM ghcr.io/foundry-rs/foundry:stable",
        "WORKDIR /app",
        "COPY . .",
        `RUN ${o.build ?? "forge build"}`,
        "EXPOSE 8545",
        "ENTRYPOINT []",
        `CMD ${sh(o.start ?? "anvil --host 0.0.0.0 --port 8545")}`,
      ].join("\n"),
    };
  }
  const hardhatConfig = ["hardhat.config.ts", "hardhat.config.js", "hardhat.config.cjs", "hardhat.config.mjs"].find((f) =>
    tree.has(f),
  );
  if (hardhatConfig && pkg) {
    const pm = packageManager(tree, pkg);
    const deploy = ["scripts/deploy.ts", "scripts/deploy.js"].find((f) => tree.has(f));
    const ignition = tree.list("ignition/modules").find((f) => /\.(ts|js)$/.test(f));
    const deployStep = deploy
      ? `npx hardhat run ${deploy} --network localhost`
      : ignition
        ? `npx hardhat ignition deploy ignition/modules/${ignition} --network localhost`
        : null;
    notes.push("Compiles your contracts and runs a local Hardhat chain on port 8545 (chain id 31337).");
    if (deployStep) notes.push(`Then deploys them with: ${deployStep}`);
    const start = deployStep
      ? `npx hardhat node --hostname 0.0.0.0 & sleep 6 && ${deployStep}; wait`
      : "npx hardhat node --hostname 0.0.0.0";
    return {
      framework: "hardhat",
      label: FRAMEWORKS.hardhat,
      port: 8545,
      notes,
      dockerfile: nodeApp({ ...pm, image: "node:22-slim" }, o, { build: "npx hardhat compile", start, port: 8545 }),
    };
  }

  if (tree.has("artisan") && tree.has("composer.json")) {
    const assets = pkg && scripts.build ? packageManager(tree, pkg) : null;
    notes.push("Served by Apache from public/. Set APP_KEY and your database variables under Environment.");
    return {
      framework: "laravel",
      label: FRAMEWORKS.laravel,
      port: 80,
      notes,
      // Composer runs inside the runtime image, so packages are resolved for the PHP that serves them.
      dockerfile: [
        assets ? `FROM ${assets.image} AS assets` : "",
        assets ? "WORKDIR /app" : "",
        assets ? "COPY . ." : "",
        assets ? `RUN ${assets.install} && ${assets.run("build")}` : "",
        "FROM php:8.4-apache",
        "RUN apt-get update && apt-get install -y --no-install-recommends git unzip libzip-dev libpng-dev libpq-dev libicu-dev \\",
        "  && docker-php-ext-install pdo_mysql pdo_pgsql zip gd intl bcmath opcache && a2enmod rewrite \\",
        "  && pecl install redis && docker-php-ext-enable redis \\",
        "  && rm -rf /var/lib/apt/lists/* /tmp/pear",
        // The proxy terminates HTTPS; without this Laravel builds http:// links and asset URLs.
        `RUN echo 'SetEnvIf X-Forwarded-Proto "^https$" HTTPS=on' > /etc/apache2/conf-enabled/forwarded-https.conf`,
        "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer",
        "ENV APACHE_DOCUMENT_ROOT=/var/www/html/public COMPOSER_ALLOW_SUPERUSER=1",
        "RUN sed -ri 's!/var/www/html!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/sites-available/*.conf \\",
        "  && sed -ri 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf",
        "WORKDIR /var/www/html",
        "COPY . .",
        assets ? "COPY --from=assets /app/public/build /var/www/html/public/build" : "",
        `RUN ${o.install ?? "composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-scripts"}`,
        "RUN mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views bootstrap/cache \\",
        "  && chown -R www-data:www-data storage bootstrap/cache",
        o.build ? `RUN ${o.build}` : "",
        "EXPOSE 80",
        `CMD ${sh(o.start ?? LARAVEL_START)}`,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  const composer = (tree.read("composer.json") ?? "").toLowerCase();
  if (tree.has("spark") && (composer.includes("codeigniter4/") || tree.has("app/Config/App.php"))) {
    return {
      framework: "codeigniter",
      label: FRAMEWORKS.codeigniter,
      port: 80,
      notes: [
        "Served by Apache from public/ with CI_ENVIRONMENT=production. app_baseURL is set to the app's address on deploy.",
        "Database settings go in database_default_* variables (hostname, database, username, password, DBDriver, port).",
      ],
      dockerfile: codeigniter4(o),
    };
  }
  if (tree.has("system/core/CodeIgniter.php") || (tree.has("application/config/config.php") && tree.has("index.php"))) {
    return {
      framework: "codeigniter3",
      label: FRAMEWORKS.codeigniter3,
      port: 80,
      notes: [
        "Served by Apache from the project root on PHP 8.2.",
        "CodeIgniter 3 keeps base_url and database settings in application/config, so set them there (or read them with getenv()).",
      ],
      dockerfile: codeigniter3(tree, o),
    };
  }

  if (pkg) {
    const pm = packageManager(tree, pkg);
    if (deps.next) {
      return {
        framework: "nextjs",
        label: FRAMEWORKS.nextjs,
        port: 3000,
        notes,
        dockerfile: nodeApp(pm, o, { build: pm.run("build"), start: pm.run("start"), port: 3000 }),
      };
    }
    if (deps.nuxt) {
      return {
        framework: "nuxt",
        label: FRAMEWORKS.nuxt,
        port: 3000,
        notes,
        dockerfile: nodeApp(pm, o, { build: pm.run("build"), start: "node .output/server/index.mjs", port: 3000 }),
      };
    }
    if (deps["@sveltejs/kit"] && deps["@sveltejs/adapter-node"]) {
      return {
        framework: "sveltekit",
        label: FRAMEWORKS.sveltekit,
        port: 3000,
        notes,
        dockerfile: nodeApp(pm, o, { build: pm.run("build"), start: "node build", port: 3000 }),
      };
    }
    const staticTool = ["vite", "react-scripts", "astro", "@angular/core", "@vue/cli-service", "parcel"].some((d) => deps[d]);
    if (staticTool && scripts.build && !scripts.start?.match(/\bnode\b/)) {
      return {
        framework: "vite",
        label: FRAMEWORKS.vite,
        port: 80,
        notes: ["Built once, then served as static files by nginx."],
        dockerfile: staticBuild(pm, o, pm.run("build"), staticOutDir(tree, deps)),
        files: { "bastion-nginx.conf": NGINX_SPA },
      };
    }
    const start = scripts.start ? pm.run("start") : pkg.main ? `node ${pkg.main}` : tree.has("index.js") ? "node index.js" : null;
    if (start || o.start) {
      if (!scripts.start && deps.typescript) notes.push("No start script found. Set a start command if this isn't right.");
      return {
        framework: "node",
        label: FRAMEWORKS.node,
        port: 3000,
        notes: [...notes, "Your app should listen on the PORT environment variable."],
        dockerfile: nodeApp(pm, o, { build: scripts.build ? pm.run("build") : null, start: start ?? "", port: 3000 }),
      };
    }
  }

  if (tree.has("manage.py")) {
    const project = tree.list(".").find((dir) => tree.has(`${dir}/wsgi.py`));
    return {
      framework: "django",
      label: FRAMEWORKS.django,
      port: 8000,
      notes: project ? [] : ["Couldn't find wsgi.py. Set a start command."],
      dockerfile: pythonApp(
        tree,
        o,
        `python manage.py collectstatic --noinput || true; gunicorn ${project ?? "app"}.wsgi --bind 0.0.0.0:$PORT`,
        "gunicorn",
      ),
    };
  }
  if (tree.has("requirements.txt") || tree.has("pyproject.toml")) {
    const py = pythonDeps(tree);
    if (py.includes("fastapi")) {
      const mod = pythonModule(tree, "FastAPI(");
      return {
        framework: "fastapi",
        label: FRAMEWORKS.fastapi,
        port: 8000,
        notes: [`Starts ${mod}:app with uvicorn.`],
        dockerfile: pythonApp(tree, o, `uvicorn ${mod}:app --host 0.0.0.0 --port $PORT`, "uvicorn"),
      };
    }
    if (py.includes("flask")) {
      const mod = pythonModule(tree, "Flask(");
      return {
        framework: "flask",
        label: FRAMEWORKS.flask,
        port: 8000,
        notes: [`Starts ${mod}:app with gunicorn.`],
        dockerfile: pythonApp(tree, o, `gunicorn ${mod}:app --bind 0.0.0.0:$PORT`, "gunicorn"),
      };
    }
    const mod = pythonModule(tree, "__main__");
    return {
      framework: "python",
      label: FRAMEWORKS.python,
      port: 8000,
      notes: ["Your app should listen on the PORT environment variable."],
      dockerfile: pythonApp(tree, o, `python ${mod.replaceAll(".", "/")}.py`, "pip"),
    };
  }

  if (tree.has("go.mod")) {
    return {
      framework: "go",
      label: FRAMEWORKS.go,
      port: 8080,
      notes: ["Your app should listen on the PORT environment variable (8080)."],
      dockerfile: [
        "FROM golang:1.24-alpine AS build",
        "WORKDIR /src",
        "COPY . .",
        `RUN ${o.build ?? "CGO_ENABLED=0 go build -o /out/server ."}`,
        "FROM alpine:3.21",
        "RUN apk add --no-cache ca-certificates",
        "COPY --from=build /out/server /server",
        "ENV PORT=8080",
        "EXPOSE 8080",
        `CMD ${o.start ? sh(o.start) : '["/server"]'}`,
      ].join("\n"),
    };
  }

  if (tree.has("Cargo.toml")) {
    const cargo = tree.read("Cargo.toml") ?? "";
    const bin = cargo.match(/\[package\][^[]*?name\s*=\s*"([^"]+)"/)?.[1] ?? "app";
    return {
      framework: "rust",
      label: FRAMEWORKS.rust,
      port: 8080,
      notes: [`Builds the ${bin} binary in release mode. It should listen on the PORT environment variable (8080).`],
      dockerfile: [
        "FROM rust:1-slim AS build",
        "RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*",
        "WORKDIR /src",
        "COPY . .",
        `RUN ${o.build ?? "cargo build --release"}`,
        "FROM debian:bookworm-slim",
        "RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 && rm -rf /var/lib/apt/lists/*",
        `COPY --from=build /src/target/release/${bin} /usr/local/bin/app`,
        "ENV PORT=8080",
        "EXPOSE 8080",
        `CMD ${o.start ? sh(o.start) : '["/usr/local/bin/app"]'}`,
      ].join("\n"),
    };
  }

  if (tree.has("composer.json") || tree.has("index.php")) {
    return {
      framework: "php",
      label: FRAMEWORKS.php,
      port: 80,
      notes: [],
      dockerfile: [
        "FROM php:8.4-apache",
        "RUN docker-php-ext-install pdo_mysql mysqli && a2enmod rewrite",
        `RUN echo 'SetEnvIf X-Forwarded-Proto "^https$" HTTPS=on' > /etc/apache2/conf-enabled/forwarded-https.conf`,
        "WORKDIR /var/www/html",
        "COPY . .",
        tree.has("composer.json") ? "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer" : "",
        tree.has("composer.json")
          ? `RUN ${o.install ?? "COMPOSER_ALLOW_SUPERUSER=1 composer install --no-dev --no-interaction --prefer-dist"}`
          : "",
        "EXPOSE 80",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (tree.has("index.html")) {
    return {
      framework: "static",
      label: FRAMEWORKS.static,
      port: 80,
      notes: ["Served as static files by nginx."],
      dockerfile: ["FROM nginx:1.27-alpine", "COPY . /usr/share/nginx/html", "EXPOSE 80"].join("\n"),
    };
  }

  throw new Error(
    "Couldn't tell what kind of project this is. Add a Dockerfile, or check the root directory setting points at your app.",
  );
}

export const DOCKERIGNORE = ["node_modules", ".git", ".next", "target", "vendor", "__pycache__", ".venv"].join("\n");
