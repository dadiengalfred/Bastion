<?php

use App\Models\Machine;
use App\Models\Workspace;
use App\Support\Deploys\DeployRequest;

test('a machine without a name of its own gets an sslip.io address', function () {
    $machine = Machine::factory()->for(Workspace::factory()->create())->create(['ip_address' => '203.0.113.7']);

    expect(DeployRequest::freeAddressBase($machine))->toBe('203-0-113-7.sslip.io');
});

test('a machine listed in BASTION_APPS_DOMAINS gets that name instead', function () {
    config(['serveros.apps_domains' => ' 198.51.100.4 = other.example.com , 203.0.113.7=Bastion.DuckDNS.org']);
    $machine = Machine::factory()->for(Workspace::factory()->create())->create(['ip_address' => '203.0.113.7']);
    $other = Machine::factory()->for(Workspace::factory()->create())->create(['ip_address' => '203.0.113.8']);

    expect(DeployRequest::freeAddressBase($machine))->toBe('bastion.duckdns.org')
        ->and(DeployRequest::freeAddressBase($other))->toBe('203-0-113-8.sslip.io');
});
