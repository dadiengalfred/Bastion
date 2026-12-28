<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class TestEmail extends Mailable
{
    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Bastion test email');
    }

    public function content(): Content
    {
        return new Content(htmlString: '<p style="font-family:sans-serif;font-size:14px">If you can read this, Bastion email works. Sent through <strong>'.e((string) config('mail.default')).'</strong>.</p>');
    }
}
