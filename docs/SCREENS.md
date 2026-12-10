# RentEase screen guide

Every screen in RentEase, grouped by who uses it and what they are doing. 74 screens, captured from the demo organization **Mithila Rentals (Demo)** (`pnpm db:seed`) on a phone-sized screen (390 pixels wide), the way most landlords and renters will use it. Section 12 shows a few screens on a computer.

Demo people: owner Ramesh Jha, property manager Kavita Thakur (Donar Girls PG only) and renter Priya Jha (Flat 201, Lalbagh Residency). Names, numbers and amounts are made up.

To regenerate after the app changes: `pnpm db:seed` (once), `pnpm build`, then `pnpm docs:screens`. This file is written by `tests/screens/screens.spec.ts`; edit that file rather than this one.

- [1. Signing in and getting started](#1-signing-in-and-getting-started)
- [2. Landlord: dashboard, properties and units](#2-landlord-dashboard-properties-and-units)
- [3. Landlord: renters and tenancies](#3-landlord-renters-and-tenancies)
- [4. Landlord: rent, payments, receipts and move-out](#4-landlord-rent-payments-receipts-and-move-out)
- [5. Landlord: maintenance and expenses](#5-landlord-maintenance-and-expenses)
- [6. Landlord: notifications](#6-landlord-notifications)
- [7. Landlord: reports](#7-landlord-reports)
- [8. Landlord: team and settings](#8-landlord-team-and-settings)
- [9. Property manager](#9-property-manager)
- [10. Renter portal](#10-renter-portal)
- [11. Platform admin (RentEase staff)](#11-platform-admin-rentease-staff)
- [12. On a computer](#12-on-a-computer)

## 1. Signing in and getting started

Everyone signs in with their mobile number and a one-time code sent on WhatsApp. There are no passwords to remember. A new landlord sets up their organization once.

### Sign in

Enter the 10-digit mobile number. New users get an account automatically on first sign-in. Staff without WhatsApp can use the Email tab.

<img src="screens/01-sign-in.jpg" alt="Sign in" width="320">

### Enter the code

The 6-digit code arrives on WhatsApp and is valid for 5 minutes. Three wrong tries end the code; resending is limited to protect the number.

<img src="screens/02-enter-the-code.jpg" alt="Enter the code" width="320">

### Set up your organization

A first-time landlord names their business and city. This creates the organization with them as owner.

<img src="screens/03-set-up-your-organization.jpg" alt="Set up your organization" width="320">

## 2. Landlord: dashboard, properties and units

Ramesh Jha owns Mithila Rentals (Demo): 3 properties and 9 units in Darbhanga. These screens are what an owner sees every day.

### Dashboard

Money to collect this month, overdue rent, money collected, deposits held, expenses and open repairs, plus anything that needs attention.

<img src="screens/04-dashboard.jpg" alt="Dashboard" width="320">

### Switch organization

People who work for more than one landlord switch between organizations here. The role in each is shown.

<img src="screens/05-switch-organization.jpg" alt="Switch organization" width="320">

### Properties

All properties with unit counts and occupancy. Search, filter by type or city, and see archived ones.

<img src="screens/06-properties.jpg" alt="Properties" width="320">

### Property details

Address, units with their status and rent, the assigned property managers, and actions to add units or archive.

<img src="screens/07-property-details.jpg" alt="Property details" width="320">

### Add a property

Name, type, address with PIN code, amenities and an optional external owner.

<img src="screens/08-add-a-property.jpg" alt="Add a property" width="320">

### Add a unit

A flat, room or shop with expected rent and usual deposit in rupees, area and furnishing.

<img src="screens/09-add-a-unit.jpg" alt="Add a unit" width="320">

### Units

Every unit across properties, filterable by status: vacant, reserved, occupied, under maintenance.

<img src="screens/10-units.jpg" alt="Units" width="320">

### Unit details

The unit's current tenancy and its full rental history. A vacant unit shows Start tenancy.

<img src="screens/11-unit-details.jpg" alt="Unit details" width="320">

## 3. Landlord: renters and tenancies

A renter is a person; a tenancy is their agreement on one unit. The demo has current, upcoming and past tenancies.

### Renters

All renters with their mobile number, current home and portal access.

<img src="screens/12-renters.jpg" alt="Renters" width="320">

### Renter details

Contact details, emergency contact, their tenancies, and the renter portal invitation.

<img src="screens/13-renter-details.jpg" alt="Renter details" width="320">

### Add a renter

Name and mobile are required. No ID numbers are stored.

<img src="screens/14-add-a-renter.jpg" alt="Add a renter" width="320">

### Tenancies

Active, upcoming, ending and past tenancies with rent and dates.

<img src="screens/15-tenancies.jpg" alt="Tenancies" width="320">

### Start a tenancy

Pick the unit and renter (new or existing), rent, deposit, due day, grace days and notice period. A preview shows the first bill. Save as a draft or activate.

<img src="screens/16-start-a-tenancy.jpg" alt="Start a tenancy" width="320">

### Tenancy details

Rent account (invoices, payments, advance), deposit ledger, terms history, timeline of every change, and actions: give notice, renew, change rent, add a co-renter, move out.

<img src="screens/17-tenancy-details.jpg" alt="Tenancy details" width="320">

### A past tenancy

After move-out everything is kept: invoices, payments, the final statement and how the deposit was settled.

<img src="screens/18-a-past-tenancy.jpg" alt="A past tenancy" width="320">

## 4. Landlord: rent, payments, receipts and move-out

Invoices are created automatically a few days before each month. Payments can be partial or cover several months; each gets a numbered receipt.

### Invoices: unpaid

Unpaid invoices with amount due and due date. Tabs for overdue, paid, void and all.

<img src="screens/19-invoices-unpaid.jpg" alt="Invoices: unpaid" width="320">

### Invoices: overdue

Overdue means past the due date plus grace days, counted in India time.

<img src="screens/20-invoices-overdue.jpg" alt="Invoices: overdue" width="320">

### Overdue invoice

Lines with the calculation shown, payments against it, and actions: record payment, send reminder, share on WhatsApp, add a charge, adjust or void.

<img src="screens/21-overdue-invoice.jpg" alt="Overdue invoice" width="320">

### Part-paid invoice

A partly paid invoice shows what was paid and what is still due.

<img src="screens/22-part-paid-invoice.jpg" alt="Part-paid invoice" width="320">

### Record a payment

Amount, how it was paid (cash, UPI, bank transfer, cheque), date and reference. It goes to the chosen invoice first, then the oldest dues; anything extra is kept as advance.

<img src="screens/23-record-a-payment.jpg" alt="Record a payment" width="320">

### Payments

Every payment received with method and receipt number.

<img src="screens/24-payments.jpg" alt="Payments" width="320">

### Payment details

Where the money went, and the option to reverse a payment recorded by mistake (with a reason).

<img src="screens/25-payment-details.jpg" alt="Payment details" width="320">

### Receipt

Numbered receipt with the amount in words, ready to download as PDF or share on WhatsApp.

<img src="screens/26-receipt.jpg" alt="Receipt" width="320">

### Move out

Pick the move-out date to see the final statement: the last month prorated, deductions, the deposit set against dues, and the refund.

<img src="screens/27-move-out.jpg" alt="Move out" width="320">

## 5. Landlord: maintenance and expenses

Repair requests come from renters (portal) or staff. Expenses record money spent on properties.

### Maintenance requests

Open and in-progress requests first, urgent and high priority at the top.

<img src="screens/28-maintenance-requests.jpg" alt="Maintenance requests" width="320">

### Maintenance request

The full history, replies to the renter, internal notes the renter never sees, status buttons, and Record expense for the repair.

<img src="screens/29-maintenance-request.jpg" alt="Maintenance request" width="320">

### New maintenance request

Staff can raise a request for any unit.

<img src="screens/30-new-maintenance-request.jpg" alt="New maintenance request" width="320">

### Expenses

Filter by property, category and dates, with the total. Mistakes are voided with a reason, never deleted.

<img src="screens/31-expenses.jpg" alt="Expenses" width="320">

### Record an expense

Property (and optionally unit), category, amount, date, payee and method.

<img src="screens/32-record-an-expense.jpg" alt="Record an expense" width="320">

## 6. Landlord: notifications

In-app notices for staff, and a history of everything sent to renters.

### Notifications inbox

New repair requests, renter replies and other notices. The bell in the header shows the unread count.

<img src="screens/33-notifications-inbox.jpg" alt="Notifications inbox" width="320">

### Sent to renters

Every reminder and receipt sent to renters, in the portal or by email, with its delivery status. Failed emails can be retried.

<img src="screens/34-sent-to-renters.jpg" alt="Sent to renters" width="320">

## 7. Landlord: reports

Each report shows its period and when it was generated, filters by dates and property, and downloads as CSV for Excel or a CA.

### Reports

The eight reports.

<img src="screens/35-reports.jpg" alt="Reports" width="320">

### Report: rent collection by month

Rent billed and money collected each month, with the number of payments.

<img src="screens/36-report-rent-collection-by-month.jpg" alt="Report: rent collection by month" width="320">

### Report: outstanding and overdue

Every unpaid invoice with renter, unit, balance and days overdue.

<img src="screens/37-report-outstanding-and-overdue.jpg" alt="Report: outstanding and overdue" width="320">

### Report: occupancy

Occupied, reserved, vacant and under-maintenance units per property, as of today.

<img src="screens/38-report-occupancy.jpg" alt="Report: occupancy" width="320">

### Report: property income and expenses

Rent collected, expenses and net per property. Deposits are not counted as income.

<img src="screens/39-report-property-income-and-expenses.jpg" alt="Report: property income and expenses" width="320">

### Report: payment methods

How renters paid: cash, UPI, bank transfer, cheque.

<img src="screens/40-report-payment-methods.jpg" alt="Report: payment methods" width="320">

### Report: tenancy expiries

Agreements ending or moving out in the period.

<img src="screens/41-report-tenancy-expiries.jpg" alt="Report: tenancy expiries" width="320">

### Report: expense summary

Expenses by category.

<img src="screens/42-report-expense-summary.jpg" alt="Report: expense summary" width="320">

### Report: deposit liability

Per tenancy: deposit agreed, received, deducted, refunded and still held.

<img src="screens/43-report-deposit-liability.jpg" alt="Report: deposit liability" width="320">

## 8. Landlord: team and settings

Owners invite staff and control what each role can do.

### Team

Members with roles (owner, admin, property manager, accountant), invitations by mobile or email, and property assignments.

<img src="screens/44-team.jpg" alt="Team" width="320">

### Settings

Organization details, billing (invoice lead days, landlord PAN for receipts) and rent reminder schedule.

<img src="screens/45-settings.jpg" alt="Settings" width="320">

## 9. Property manager

Kavita Thakur is a property manager assigned only to Donar Girls PG. She sees and acts on that property only.

### Manager's dashboard

The same dashboard, limited to her assigned property.

<img src="screens/46-manager-s-dashboard.jpg" alt="Manager's dashboard" width="320">

### Manager's properties

Only Donar Girls PG is listed.

<img src="screens/47-manager-s-properties.jpg" alt="Manager's properties" width="320">

### Manager's invoices

Only invoices for her property's tenancies.

<img src="screens/48-manager-s-invoices.jpg" alt="Manager's invoices" width="320">

### Manager's report

Reports cover only her property, and she can view them but not download CSV.

<img src="screens/49-manager-s-report.jpg" alt="Manager's report" width="320">

### Another property is hidden

Opening a property she isn't assigned to shows Page not found, the same as an address that doesn't exist.

<img src="screens/50-another-property-is-hidden.jpg" alt="Another property is hidden" width="320">

## 10. Renter portal

Priya Jha rents Flat 201. The landlord shares a one-time link; she signs in with her own mobile and sees only her own rental.

### Invite a renter to the portal

The landlord creates a one-time link (valid 7 days) and shares it on WhatsApp or copies it.

<img src="screens/51-invite-a-renter-to-the-portal.jpg" alt="Invite a renter to the portal" width="320">

### Open the invitation

The renter sees who invited them and a masked mobile number, then signs in with that number.

<img src="screens/52-open-the-invitation.jpg" alt="Open the invitation" width="320">

### Confirm access

Only a login whose verified mobile matches the renter's can open the rental, so a forwarded link is useless to anyone else.

<img src="screens/53-confirm-access.jpg" alt="Confirm access" width="320">

### Renter home

What she owes and when it's due, overdue amounts, monthly rent, deposit held, landlord contact and invoices to pay.

<img src="screens/54-renter-home.jpg" alt="Renter home" width="320">

### Renter's invoice

The invoice lines and any payments against it.

<img src="screens/55-renter-s-invoice.jpg" alt="Renter's invoice" width="320">

### Renter's payments

Every payment with its receipt.

<img src="screens/56-renter-s-payments.jpg" alt="Renter's payments" width="320">

### Renter's receipt

The receipt, downloadable as PDF.

<img src="screens/57-renter-s-receipt.jpg" alt="Renter's receipt" width="320">

### Renter's repair requests

Her requests and their status.

<img src="screens/58-renter-s-repair-requests.jpg" alt="Renter's repair requests" width="320">

### Repair request thread

Replies from the landlord and status changes. Internal staff notes never appear here.

<img src="screens/59-repair-request-thread.jpg" alt="Repair request thread" width="320">

### Raise a repair request

Category and details for her current home.

<img src="screens/60-raise-a-repair-request.jpg" alt="Raise a repair request" width="320">

### Renter's notifications

Receipts, reminders and repair updates.

<img src="screens/61-renter-s-notifications.jpg" alt="Renter's notifications" width="320">

### Renter's profile

She can update her email and how she is contacted. Name and mobile stay with the landlord.

<img src="screens/62-renter-s-profile.jpg" alt="Renter's profile" width="320">

### Someone else's invoice is hidden

Opening another renter's invoice shows Page not found.

<img src="screens/63-someone-else-s-invoice-is-hidden.jpg" alt="Someone else's invoice is hidden" width="320">

## 11. Platform admin (RentEase staff)

Platform staff see counts and health, never customers' tenancies, renters or payments. Contact details are masked. Every action needs a reason and is logged.

### Platform overview

Platform counts, notification delivery, background job runs and the log of admin actions.

<img src="screens/64-platform-overview.jpg" alt="Platform overview" width="320">

### Organizations

Activity counts and status for each organization.

<img src="screens/65-organizations.jpg" alt="Organizations" width="320">

### Users

Logins with masked mobile and email, for abuse review.

<img src="screens/66-users.jpg" alt="Users" width="320">

### Suspend an organization

Suspending needs a reason. Members are locked out and no invoices or reminders are sent; nothing is deleted.

<img src="screens/67-suspend-an-organization.jpg" alt="Suspend an organization" width="320">

### Suspended organization

The organization is marked suspended with the reason, and can be reactivated.

<img src="screens/68-suspended-organization.jpg" alt="Suspended organization" width="320">

### What members see when suspended

Members can't open a suspended organization. They are told to contact RentEase support.

<img src="screens/69-what-members-see-when-suspended.jpg" alt="What members see when suspended" width="320">

### Admin area is hidden from customers

Anyone who isn't platform staff gets Page not found at /admin.

<img src="screens/70-admin-area-is-hidden-from-customers.jpg" alt="Admin area is hidden from customers" width="320">

## 12. On a computer

Every screen also works on a laptop or desktop. A few examples at 1280 pixels wide.

### Dashboard on a computer

The same dashboard with more room.

<img src="screens/71-dashboard-on-a-computer.jpg" alt="Dashboard on a computer" width="720">

### Invoices on a computer

All invoices with status.

<img src="screens/72-invoices-on-a-computer.jpg" alt="Invoices on a computer" width="720">

### Tenancy on a computer

Rent account, deposit and timeline side by side.

<img src="screens/73-tenancy-on-a-computer.jpg" alt="Tenancy on a computer" width="720">

### Report on a computer

The full table without scrolling sideways.

<img src="screens/74-report-on-a-computer.jpg" alt="Report on a computer" width="720">
