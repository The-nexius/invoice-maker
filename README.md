# Invoice Maker — free invoices, no account, nothing leaves your device

A complete invoice and estimate maker that runs entirely in your browser.

**Try it live:** https://contextone.space/invoice-maker/?utm_source=github&utm_medium=repo

## The privacy promise, exactly

Your invoices and client data are never sent anywhere. The app makes no network calls — everything is stored only in your browser, on your device.

There is no account, no sign-up, and no server copy of anything you type. Export a backup from Settings if you want one; clearing your browser's site data deletes the app's data, because the data never existed anywhere else.

## What it does

- Invoices and estimates with your business details, logo, and three templates
- Client and item libraries that autofill as you work
- Tax, discount, and deposit fields on any document
- PDF download and print
- A numbered, searchable list of your documents, marked paid or unpaid
- Backup export and import (one JSON file, yours)

## Pricing

Invoices are free and unlimited. Pro — $4.99/month or $39 one-time, through the live app — removes the Clearline Studio line from your PDFs and printouts. No account either way.

## Running it yourself

Open `index.html` in a browser, or serve the folder with any static host. There is no build step and no backend. PDF generation uses the vendored jsPDF 2.5.1 (MIT, © Parallax — see the header in `vendor/jspdf.umd.min.js`), so the app works fully offline.

## Who makes it

Clearline Studio — https://contextone.space
