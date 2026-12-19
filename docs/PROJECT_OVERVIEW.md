# RentLock Property Management System - Project Overview

## 1. Executive Summary
**RentLock** is an enterprise-grade, multi-tenant Real Estate & Property Management Software (SaaS) designed for property owners, site managers, leasing teams, and residents. It provides end-to-end operational automation across residential and commercial real estate portfolios, including tenant onboarding, leasing lifecycles, automated rent collection, facility maintenance dispatch, parking allocation, visitor security, staff attendance tracking, and governance compliance.

This document serves as the architectural foundation and business blueprint for building the **Node.js + Express + TypeScript + Prisma ORM + MySQL** backend API that powers the existing React frontend.

---

## 2. System Personas & User Portals
The platform enforces role-based segregation of duties across four distinct user personas:

### 1. Super Administrator (`admin`)
* **Primary Persona:** Robert King (Head of Property Governance & Operations)
* **Scope:** Entire real estate portfolio across all cities, regions, and buildings.
* **Responsibilities:**
  - Create and manage properties, buildings, and physical asset entities.
  - Assign operational property managers and link property owners.
  - Full financial oversight: rent ledgers, vendor invoice payouts, payment reconciliations, and tax statements.
  - Role-Based Access Control (RBAC) governance: configure granular capability overrides for managers and owners.
  - Operations command center: security passes, vendor compliance, staff clearance, and system backups.
  - Immutable governance audit log review.

### 2. Property Manager (`manager`)
* **Primary Persona:** Sarah Jenkins (Lead On-Site Operations Manager)
* **Scope:** Restricted strictly to assigned properties and buildings (e.g. 4 properties · 118 units).
* **Responsibilities:**
  - Resident onboarding: enroll new tenants, set up unit accounts, and issue portal activation links.
  - Unit turnovers: update move-in/move-out readiness, inspections, and specs.
  - Maintenance triage: assign work orders to technicians within authorized spending caps.
  - Facility operations: assign vehicle parking stalls, register visitors, and manage on-duty staff.
  - Tenant communication: dispatch building broadcast notices and direct resident messages.

### 3. Property Owner (`owner`)
* **Primary Persona:** Claire Bennett (Asset Owner & Investor)
* **Scope:** Restricted strictly to owned properties and financial ledgers.
* **Responsibilities:**
  - Asset performance tracking: net operating income (NOI), cash-on-cash return, and occupancy yield.
  - Monthly distribution & disbursement tracking into bank accounts.
  - Capital expense (CapEx) and operational expense (OpEx) reviews.
  - Read-only resident roster (with personal phone & email PII protected according to governance settings).

### 4. Tenant / Resident (`tenant`)
* **Primary Persona:** Rebecca Miller (Unit A-204 Resident)
* **Scope:** Restricted strictly to their leased household and unit.
* **Responsibilities:**
  - View digital lease agreement and terms.
  - Pay monthly rent online via card, ACH, or check credit.
  - Submit maintenance requests with photo attachments and track repair progress.
  - Generate digital visitor parking passes for incoming guests.
  - Two-way communication with property management.

---

## 3. Core Functional Modules

```
                    ┌────────────────────────────────────────────────────────┐
                    │            RentLock Core Platform Modules              │
                    └───────────────────────────┬────────────────────────────┘
                                                │
         ┌──────────────────┬───────────────────┼───────────────────┬──────────────────┐
         │                  │                   │                   │                  │
┌────────┴────────┐ ┌───────┴───────┐ ┌─────────┴─────────┐ ┌───────┴────────┐ ┌───────┴────────┐
│  Properties &   │ │   Tenants &   │ │  Leases, Billing  │ │  Maintenance & │ │ Operations &   │
│  Units Engine   │ │   Residents   │ │   & Collections   │ │   Facilities   │ │ Governance RBAC│
└─────────────────┘ └───────────────┘ └───────────────────┘ └────────────────┘ └────────────────┘
```

### Module 1: Properties, Buildings & Units Engine
- Hierarchical property-to-unit mapping.
- Tracking unit amenities, square footage, bed/bath counts, target rent, and turnover status (`Occupied`, `Vacant`, `Maintenance`, `Reserved`).
- Multi-building portfolio metrics: total unit capacity, occupancy percentages, and revenue aggregates.

### Module 2: Tenant Lifecycle & Directory
- Digital application review and resident onboarding.
- Household profile management: primary tenant, co-occupants, emergency contacts, and vehicle plates.
- Status management: `Active`, `Pending Onboarding`, `Notice Given`, `Past Resident`.

### Module 3: Leases, Invoicing & Rent Collections
- Digital lease agreements: fixed-term, month-to-month, renewal notices, and rent schedules.
- Automated monthly invoice generation with invoice numbering (`INV-YYYYMM-XXXX`).
- Payment logging: partial payments, online Stripe/ACH processing, physical checks, cash drawer entries, and fee waivers.
- Grace period and late fee percentage calculations.

### Module 4: Maintenance Work Orders & Complaint Board
- Ticket creation by tenants or managers with priority ratings (`Low`, `Medium`, `High`, `Emergency`).
- Cost estimation and automated escalation to Admin if repair estimates exceed the manager's spending limit.
- Technician dispatch and resolution verification with before/after work notes.

### Module 5: Operations & Facility Command Center
- **Vendor & Payees Directory:** W-9 tracking, Certificate of Insurance (COI) verification, and invoice disbursements.
- **Parking Management:** Physical stall mapping (`Standard Covered`, `EV Charging`, `Visitor Reserved`, `Handicap`), vehicle plate assignment, and monthly add-on fees.
- **Visitor Security Passes:** Digital entry pass generation with expiry timers and front desk intercom clearance.
- **Staff Shift Attendance:** Real-time on-duty/off-duty shift logging and physical access fob tracking.
- **Building Broadcast Hub:** Multi-channel tenant notifications (Portal notice, SMS alerts, transactional emails).

### Module 6: Governance, RBAC & Audit Trail
- Dynamic capability matrix controlling whether managers or owners can **View, Add, Edit, or Remove** Tenants and Properties.
- Immutable Governance Audit Log tracking timestamp, admin actor, affected target, before/after snapshot, and mandatory justification note.

---

## 4. Target Backend Technology Stack
To support the high-performance, type-safe, and secure requirements of RentLock, the backend must be built using:

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Runtime Environment** | Node.js (v20+ LTS) | Asynchronous, event-driven JavaScript/TypeScript runtime. |
| **Web Framework** | Express.js (v4.x / v5) | Lightweight, robust HTTP routing and middleware framework. |
| **Language** | TypeScript (v5.x) | Static typing, interface contracts, and compile-time verification. |
| **Database** | MySQL (v8.0+) | Relational SQL database with foreign key constraints and ACID compliance. |
| **ORM & Migrations** | Prisma ORM (v5.x / v6.x) | Type-safe database client, schema modeling, and automated SQL migrations. |
| **Authentication** | JWT (`jsonwebtoken`) | Stateless bearer authentication with short-lived access and refresh tokens. |
| **Password Hashing** | `bcrypt` / `bcryptjs` | Salted password hashing (salt rounds: 12). |
| **Validation & DTOs** | Zod (`zod`) | Runtime schema validation for request bodies, query parameters, and route params. |
| **Security Middlewares** | `helmet`, `cors`, `express-rate-limit` | HTTP headers hardening, origin restrictions, and brute-force protection. |
| **Logging** | `winston` & `morgan` | Structured JSON log output for requests, database queries, and audit events. |

---

## 5. Recommended Backend Project Folder Structure

```
backend/
├── prisma/
│   ├── schema.prisma              # Database schema models, relations & indexes
│   ├── seed.ts                    # Demo data seeder for immediate testing
│   └── migrations/                # Version-controlled SQL migration files
├── src/
│   ├── config/
│   │   ├── env.ts                 # Validated environment variables (via Zod)
│   │   ├── database.ts            # Prisma client singleton instance
│   │   └── constants.ts           # System-wide constants & default thresholds
│   ├── types/
│   │   ├── express.d.ts           # Type declaration merging (req.user context)
│   │   └── index.ts               # Shared TypeScript models and enums
│   ├── middlewares/
│   │   ├── auth.middleware.ts     # JWT verification & user session population
│   │   ├── rbac.middleware.ts     # Role validation & permission evaluator
│   │   ├── validate.middleware.ts # Generic Zod request schema validator
│   │   ├── error.middleware.ts    # Global centralized error handler
│   │   └── audit.middleware.ts    # Automatic mutation audit log recorder
│   ├── validators/
│   │   ├── auth.validator.ts      # Login, registration, password reset schemas
│   │   ├── property.validator.ts  # Property & unit CRUD schemas
│   │   ├── tenant.validator.ts    # Tenant onboarding & profile update schemas
│   │   ├── lease.validator.ts     # Lease drafting & signing schemas
│   │   ├── invoice.validator.ts   # Invoice generation & payment schemas
│   │   ├── maintenance.validator.ts # Work order creation & triage schemas
│   │   └── operation.validator.ts # Vendor, parking, visitor, staff schemas
│   ├── controllers/
│   │   ├── auth.controller.ts
│   │   ├── property.controller.ts
│   │   ├── unit.controller.ts
│   │   ├── tenant.controller.ts
│   │   ├── lease.controller.ts
│   │   ├── invoice.controller.ts
│   │   ├── maintenance.controller.ts
│   │   ├── operation.controller.ts
│   │   ├── report.controller.ts
│   │   └── settings.controller.ts
│   ├── services/
│   │   ├── auth.service.ts
│   │   ├── property.service.ts
│   │   ├── tenant.service.ts
│   │   ├── lease.service.ts
│   │   ├── billing.service.ts
│   │   ├── maintenance.service.ts
│   │   ├── operation.service.ts
│   │   ├── rbac.service.ts
│   │   └── audit.service.ts
│   ├── routes/
│   │   ├── index.ts               # Master router aggregator (/api/v1)
│   │   ├── auth.routes.ts
│   │   ├── property.routes.ts
│   │   ├── unit.routes.ts
│   │   ├── tenant.routes.ts
│   │   ├── lease.routes.ts
│   │   ├── invoice.routes.ts
│   │   ├── maintenance.routes.ts
│   │   ├── operation.routes.ts
│   │   ├── report.routes.ts
│   │   └── settings.routes.ts
│   ├── utils/
│   │   ├── response.ts            # Standardized JSON response helper
│   │   ├── password.ts            # Bcrypt hash and compare helpers
│   │   └── token.ts               # JWT sign and verify helpers
│   ├── app.ts                     # Express application configuration
│   └── server.ts                  # Server entry point & graceful shutdown
├── .env.example
├── tsconfig.json
└── package.json
```
