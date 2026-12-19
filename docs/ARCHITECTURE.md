# RentLock Architecture & System Design Specification

This document details the software architecture, database design, request lifecycle, authentication pipeline, and data isolation models for the RentLock backend API.

---

## 1. High-Level Architecture Overview

The system follows a **Layered Clean Architecture** pattern ensuring complete separation between presentation, validation, business domain logic, and persistent storage.

```mermaid
flowchart TD
    Client["React 19 Frontend Client (Web / Mobile)"]

    subgraph API_Gateway["Node.js / Express Security & Gateway"]
        CORS["CORS & Helmet"] --> RateLimit["Rate Limiter"]
        RateLimit --> JWTAuth["JWT Authentication Middleware"]
        JWTAuth --> RBAC["RBAC & Permission Evaluator"]
        RBAC --> ZodVal["Zod Schema Validator"]
    end

    subgraph Controllers["Controller Layer"]
        Ctrl["HTTP Controllers (Route Handlers)"]
    end

    subgraph Services["Service Layer (Domain Logic)"]
        PropSvc["Property Service"]
        TenantSvc["Tenant Service"]
        LeaseSvc["Lease & Billing Service"]
        MaintSvc["Maintenance Service"]
        OpSvc["Operations & Facility Service"]
        AuditSvc["Audit Trail Service"]
    end

    subgraph Data_Layer["Data Access & Persistence"]
        PrismaClient["Prisma ORM Client"]
        MySQL[("MySQL Relational Database")]
    end

    Client -->|HTTPS Bearer Token| CORS
    ZodVal --> Ctrl
    Ctrl --> PropSvc & TenantSvc & LeaseSvc & MaintSvc & OpSvc
    PropSvc & TenantSvc & LeaseSvc & MaintSvc & OpSvc --> AuditSvc
    PropSvc & TenantSvc & LeaseSvc & MaintSvc & OpSvc --> PrismaClient
    AuditSvc --> PrismaClient
    PrismaClient --> MySQL
```

---

## 2. Request-Response Lifecycle Flow

1. **Incoming Request:** An HTTPS request arrives with standard headers (`Content-Type: application/json` and `Authorization: Bearer <JWT>`).
2. **Security & Sanitization:** `helmet` applies defensive HTTP headers; `cors` verifies allowed origins; `rateLimit` prevents denial-of-service/brute-force.
3. **Authentication Filter:**
   - If public endpoint (`/api/v1/auth/login`), proceeds directly.
   - If protected endpoint, `auth.middleware.ts` extracts and verifies the JWT signature using `JWT_SECRET`.
   - Populates `req.user` with `{ id, email, role, permissions }`.
4. **Authorization & RBAC Filter:**
   - `rbac.middleware.ts` asserts that `req.user.role` has the required clearance (e.g. `admin`, `manager`, `owner`, `tenant`).
   - If the endpoint checks specific permissions (e.g. `canAddTenants`), it evaluates `req.user.permissions`.
5. **Data Validation:** `validate.middleware.ts` parses `req.body`, `req.query`, and `req.params` against precompiled Zod schemas. Any validation failure yields a structured `400 Bad Request` before reaching controllers.
6. **Controller Dispatch:** The controller unwraps validated input and delegates execution to the corresponding domain service.
7. **Business Logic & Persistence:** The service executes transactions via Prisma ORM inside ACID database transactions where necessary.
8. **Audit Logging:** Any state-mutating operation (`POST`, `PUT`, `PATCH`, `DELETE`) invokes `audit.service.ts` to record a non-repudiation audit trail log entry.
9. **Standardized Response:** The response is returned via a unified JSON envelope:
   ```json
   {
     "success": true,
     "data": { ... },
     "message": "Operation completed successfully"
   }
   ```

---

## 3. Authentication & JWT Token Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as User Client
    participant Auth as Auth Controller
    participant Svc as Auth Service
    participant DB as Prisma (MySQL)
    participant JWT as JWT Engine

    User->>Auth: POST /api/v1/auth/login { email, password, role }
    Auth->>Svc: login(email, password, role)
    Svc->>DB: findUnique({ where: { email } })
    DB-->>Svc: User Record (with passwordHash & UserPermission)
    Svc->>Svc: bcrypt.compare(password, user.passwordHash)
    alt Invalid Password
        Svc-->>Auth: Throw UnauthorizedException(401)
        Auth-->>User: 401 Unauthorized ("Invalid credentials")
    else Valid Password
        Svc->>JWT: signAccessToken(payload, { expiresIn: '1h' })
        Svc->>JWT: signRefreshToken(payload, { expiresIn: '7d' })
        JWT-->>Svc: { accessToken, refreshToken }
        Svc->>DB: storeRefreshToken(user.id, refreshTokenHash)
        Svc-->>Auth: { user, accessToken, refreshToken }
        Auth-->>User: 200 OK with User Profile, Tokens & Effective RBAC
    end
```

### Token Payload Structure
```typescript
interface JwtUserPayload {
  userId: number;
  email: string;
  role: 'admin' | 'manager' | 'owner' | 'tenant';
  name: string;
}
```

---

## 4. Multi-Tenant Role & Scope Isolation

To prevent unauthorized cross-tenant data leakage, every service query must enforce tenant boundary filters:

| Role | Property Isolation Filter | Unit & Tenant Isolation Filter |
| :--- | :--- | :--- |
| **`admin`** | Unrestricted (`where: {}`) | Unrestricted |
| **`manager`** | Only properties where `property.managerId === req.user.id` | Units belonging to assigned properties |
| **`owner`** | Only properties where `property.ownerId === req.user.id` | Read-only views for owned properties; tenant PII masked if configured |
| **`tenant`** | Restricted to their building | Restricted exclusively to `where: { tenantId: req.user.tenantProfile.id }` |

---

## 5. Complete Database Schema Design (Prisma ORM)

Below is the complete `prisma/schema.prisma` definition supporting all frontend modules:

```prisma
datasource db {
  provider = "mysql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

// -------------------------------------------------------------
// ENUMS
// -------------------------------------------------------------
enum UserRole {
  admin
  manager
  owner
  tenant
}

enum UnitStatus {
  Occupied
  Vacant
  Maintenance
  Reserved
}

enum TenantStatus {
  Active
  Pending
  Notice_Given
  Past
}

enum LeaseStatus {
  Draft
  Pending_Signature
  Active
  Expiring
  Terminated
}

enum InvoiceStatus {
  Pending
  Paid
  Overdue
  Cancelled
}

enum TicketPriority {
  Low
  Medium
  High
  Emergency
}

enum TicketStatus {
  Open
  In_Progress
  Pending_Approval
  Resolved
  Closed
}

enum StallType {
  Standard_Covered
  EV_Charging
  Visitor_Reserved
  Handicap
}

enum StallStatus {
  Assigned
  Vacant
}

enum ShiftStatus {
  On_Duty
  Off_Duty
}

// -------------------------------------------------------------
// USER & RBAC
// -------------------------------------------------------------
model User {
  id            Int             @id @default(autoincrement())
  email         String          @unique
  passwordHash  String
  name          String
  phone         String?
  role          UserRole        @default(manager)
  avatarUrl     String?
  createdAt     DateTime        @default(now())
  updatedAt     DateTime        @updatedAt

  // RBAC granular overrides
  permissions   UserPermission?

  // Managed and Owned Assets
  managedProperties Property[]  @relation("ManagerProperties")
  ownedProperties   Property[]  @relation("OwnerProperties")

  // Portal Profiles
  tenantProfile     Tenant?
  staffProfile      Staff?

  // Relations
  auditLogs         AuditLog[]
  broadcastsSent    Broadcast[]

  @@index([email])
  @@index([role])
}

model UserPermission {
  id                  Int      @id @default(autoincrement())
  userId              Int      @unique
  user                User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  // Simplified Core Capability Matrix
  canViewTenants      Boolean  @default(true)
  canAddTenants       Boolean  @default(true)
  canEditTenants      Boolean  @default(true)
  canDeleteTenants    Boolean  @default(false)

  canViewProperties   Boolean  @default(true)
  canAddProperties    Boolean  @default(false)
  canEditProperties   Boolean  @default(true)
  canDeleteProperties Boolean  @default(false)

  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
}

// -------------------------------------------------------------
// PROPERTIES & PHYSICAL ASSETS
// -------------------------------------------------------------
model Property {
  id              Int          @id @default(autoincrement())
  name            String
  type            String       @default("Multi-Family Residential") // e.g., Multi-Family, Mixed-Use
  address         String
  city            String
  state           String
  zipCode         String
  yearBuilt       Int?
  imageUrl        String?
  amenities       Json?        // ["Elevator", "Gym", "Pool", "EV Charging"]

  // Operational Ownership
  managerId       Int?
  manager         User?        @relation("ManagerProperties", fields: [managerId], references: [id], onDelete: SetNull)

  ownerId         Int?
  owner           User?        @relation("OwnerProperties", fields: [ownerId], references: [id], onDelete: SetNull)

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  // Child collections
  units           Unit[]
  leases          Lease[]
  tenants         Tenant[]
  tickets         MaintenanceTicket[]
  parkingStalls   ParkingStall[]
  visitorPasses   VisitorPass[]
  staffMembers    Staff[]
  broadcasts      Broadcast[]
  expenses        Expense[]

  @@index([city, state])
  @@index([managerId])
  @@index([ownerId])
}

model Unit {
  id              Int          @id @default(autoincrement())
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  unitNumber      String
  floor           Int          @default(1)
  bedrooms        Int          @default(1)
  bathrooms       Decimal      @db.Decimal(3, 1) @default(1.0)
  sqft            Int          @default(750)
  rentAmount      Decimal      @db.Decimal(10, 2)
  depositAmount   Decimal      @db.Decimal(10, 2)
  status          UnitStatus   @default(Vacant)

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  // Relations
  leases          Lease[]
  tenants         Tenant[]
  tickets         MaintenanceTicket[]
  invoices        Invoice[]

  @@unique([propertyId, unitNumber])
  @@index([propertyId])
  @@index([status])
}

// -------------------------------------------------------------
// TENANTS & LEASING
// -------------------------------------------------------------
model Tenant {
  id                Int          @id @default(autoincrement())
  userId            Int?         @unique
  user              User?        @relation(fields: [userId], references: [id], onDelete: SetNull)

  propertyId        Int
  property          Property     @relation(fields: [propertyId], references: [id], onDelete: Restrict)

  unitId            Int?
  unit              Unit?        @relation(fields: [unitId], references: [id], onDelete: SetNull)

  name              String
  email             String
  phone             String
  status            TenantStatus @default(Active)
  emergencyContact  String?
  vehiclePlate      String?
  moveInDate        DateTime?
  moveOutDate       DateTime?

  createdAt         DateTime     @default(now())
  updatedAt         DateTime     @updatedAt

  leases            Lease[]
  invoices          Invoice[]
  tickets           MaintenanceTicket[]
  parkingStalls     ParkingStall[]
  visitorPasses     VisitorPass[]

  @@index([propertyId])
  @@index([unitId])
  @@index([email])
}

model Lease {
  id                Int          @id @default(autoincrement())
  leaseNumber       String       @unique // LEASE-2026-XXXX
  propertyId        Int
  property          Property     @relation(fields: [propertyId], references: [id], onDelete: Restrict)

  unitId            Int
  unit              Unit         @relation(fields: [unitId], references: [id], onDelete: Restrict)

  tenantId          Int
  tenant            Tenant       @relation(fields: [tenantId], references: [id], onDelete: Restrict)

  startDate         DateTime
  endDate           DateTime
  monthlyRent       Decimal      @db.Decimal(10, 2)
  securityDeposit   Decimal      @db.Decimal(10, 2)
  status            LeaseStatus  @default(Draft)
  termsText         String?      @db.Text
  signedAt          DateTime?
  countersignedAt   DateTime?

  createdAt         DateTime     @default(now())
  updatedAt         DateTime     @updatedAt

  @@index([propertyId])
  @@index([unitId])
  @@index([tenantId])
}

// -------------------------------------------------------------
// BILLING, INVOICES & EXPENSES
// -------------------------------------------------------------
model Invoice {
  id              Int           @id @default(autoincrement())
  invoiceNumber   String        @unique // INV-202611-XXXX
  tenantId        Int
  tenant          Tenant        @relation(fields: [tenantId], references: [id], onDelete: Restrict)

  unitId          Int
  unit            Unit          @relation(fields: [unitId], references: [id], onDelete: Restrict)

  description     String        // e.g. "Monthly Rent - November 2026"
  amount          Decimal       @db.Decimal(10, 2)
  dueDate         DateTime
  issueDate       DateTime      @default(now())
  status          InvoiceStatus @default(Pending)
  paidAt          DateTime?
  paymentMethod   String?       // "Stripe Card", "ACH Direct", "Check"
  referenceNotes  String?

  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  @@index([tenantId])
  @@index([status])
  @@index([dueDate])
}

model Expense {
  id              Int          @id @default(autoincrement())
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  vendorId        Int?
  vendor          Vendor?      @relation(fields: [vendorId], references: [id], onDelete: SetNull)

  category        String       // "HVAC Maintenance", "Landscaping", "Plumbing"
  description     String
  amount          Decimal      @db.Decimal(10, 2)
  date            DateTime     @default(now())
  isPaid          Boolean      @default(false)
  paidAt          DateTime?

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([propertyId])
  @@index([category])
}

// -------------------------------------------------------------
// MAINTENANCE & WORK ORDERS
// -------------------------------------------------------------
model MaintenanceTicket {
  id              Int            @id @default(autoincrement())
  ticketNumber    String         @unique // TKT-XXXX
  propertyId      Int
  property        Property       @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  unitId          Int?
  unit            Unit?          @relation(fields: [unitId], references: [id], onDelete: SetNull)

  tenantId        Int?
  tenant          Tenant?        @relation(fields: [tenantId], references: [id], onDelete: SetNull)

  title           String
  description     String         @db.Text
  category        String         // "Plumbing", "Electrical", "Heating", "Appliances"
  priority        TicketPriority @default(Medium)
  status          TicketStatus   @default(Open)

  costEstimate    Decimal?       @db.Decimal(10, 2)
  adminApproved   Boolean        @default(false)

  assignedStaffId Int?
  assignedStaff   Staff?         @relation(fields: [assignedStaffId], references: [id], onDelete: SetNull)

  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt

  @@index([propertyId])
  @@index([status])
  @@index([priority])
}

// -------------------------------------------------------------
// OPERATIONS, FACILITIES, VENDORS & PARKING
// -------------------------------------------------------------
model Vendor {
  id              Int          @id @default(autoincrement())
  name            String
  category        String       // "HVAC Solutions", "Security Systems", "Plumbing"
  phone           String
  email           String
  coiVerified     Boolean      @default(true)
  w9OnFile        Boolean      @default(true)
  paymentTerms    String       @default("Net 30")
  bankAccountMasked String?    // "****4912"
  isActive        Boolean      @default(true)

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  expenses        Expense[]

  @@index([category])
}

model ParkingStall {
  id                  Int          @id @default(autoincrement())
  stallNumber         String       // "P-101", "P-102 (EV)"
  propertyId          Int
  property            Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  stallType           StallType    @default(Standard_Covered)
  status              StallStatus  @default(Vacant)
  monthlyFee          Decimal      @db.Decimal(8, 2) @default(150.00)

  assignedTenantId    Int?
  assignedTenant      Tenant?      @relation(fields: [assignedTenantId], references: [id], onDelete: SetNull)

  assignedVehiclePlate String?     // "NY - KJH-6821"

  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt

  @@unique([propertyId, stallNumber])
  @@index([propertyId])
  @@index([status])
}

model VisitorPass {
  id              Int          @id @default(autoincrement())
  passCode        String       @unique // V-PASS-0921
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  hostTenantId    Int
  hostTenant      Tenant       @relation(fields: [hostTenantId], references: [id], onDelete: Cascade)

  unitNumber      String
  guestName       String
  guestPhone      String?
  guestPlate      String?
  entryMethod     String       @default("Front Desk / Intercom")
  expiresAt       DateTime
  isCheckedIn     Boolean      @default(true)

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([propertyId])
  @@index([expiresAt])
}

model Staff {
  id              Int          @id @default(autoincrement())
  userId          Int?         @unique
  user            User?        @relation(fields: [userId], references: [id], onDelete: SetNull)

  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  name            String
  roleTitle       String       // "Lead Maintenance Tech", "Security Concierge"
  phone           String
  email           String
  shiftStatus     ShiftStatus  @default(Off_Duty)
  fobKeyId        String?      // "FOB-8821"

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  assignedTickets MaintenanceTicket[]

  @@index([propertyId])
  @@index([shiftStatus])
}

model Broadcast {
  id              Int          @id @default(autoincrement())
  broadcastNumber String       @unique // BC-101
  propertyId      Int?         // NULL = Portfolio-wide
  property        Property?    @relation(fields: [propertyId], references: [id], onDelete: Cascade)

  title           String
  content         String       @db.Text
  targetAudience  String       @default("All Building Residents")
  isUrgent        Boolean      @default(false)
  sentByUserId    Int
  sentByUser      User         @relation(fields: [sentByUserId], references: [id], onDelete: Restrict)

  createdAt       DateTime     @default(now())

  @@index([propertyId])
  @@index([createdAt])
}

// -------------------------------------------------------------
// GOVERNANCE & AUDIT TRAIL
// -------------------------------------------------------------
model AuditLog {
  id              Int          @id @default(autoincrement())
  auditId         String       @unique // AUD-1731748293
  userId          Int?
  user            User?        @relation(fields: [userId], references: [id], onDelete: SetNull)

  userLabel       String       // "Robert King (Admin)"
  action          String       // "Updated Account Permissions"
  target          String       // "Sarah Jenkins (manager)"
  beforeAfter     String?      // "canDeleteTenants: false -> true"
  reason          String       // Mandatory audit justification

  createdAt       DateTime     @default(now())

  @@index([userId])
  @@index([action])
  @@index([createdAt])
}

// -------------------------------------------------------------
// EXTENDED OPERATIONAL & FINANCIAL SUBSYSTEMS
// -------------------------------------------------------------
model Receipt {
  id              Int          @id @default(autoincrement())
  receiptNumber   String       @unique // RCT-8902 or CSH-8902
  invoiceId       Int
  date            DateTime     @default(now())
  amount          Decimal      @db.Decimal(10, 2)
  method          String       // "ACH Bank Transfer", "Cash Drawer", "Stripe"
  status          String       @default("Posted") // Posted, Voided
  receivedByStaff String?
  cashDrawerRef   String?
  auditNotes      String?

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([invoiceId])
  @@index([status])
}

model SecurityDeposit {
  id              Int          @id @default(autoincrement())
  depositNumber   String       @unique // DEP-101
  tenantId        Int
  tenant          Tenant       @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  escrowAccountId String       // "CHASE-ESCROW-8910"
  originalAmount  Decimal      @db.Decimal(10, 2)
  accruedInterest Decimal      @db.Decimal(10, 2) @default(0)
  totalHeld       Decimal      @db.Decimal(10, 2)
  deductionAmount Decimal      @db.Decimal(10, 2) @default(0)
  deductionReason String?
  refundedAmount  Decimal      @db.Decimal(10, 2) @default(0)
  status          String       @default("Held in Escrow") // "Held in Escrow", "Disposition Due", "Refunded"

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([tenantId])
  @@index([propertyId])
  @@index([status])
}

model LedgerAdjustment {
  id              Int          @id @default(autoincrement())
  tenantId        Int
  tenant          Tenant       @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  type            String       // "Credit (Concession)", "Late Fee Waiver", "Debit Charge"
  amount          Decimal      @db.Decimal(10, 2)
  reason          String

  createdAt       DateTime     @default(now())

  @@index([tenantId])
  @@index([propertyId])
}

model PreventiveSchedule {
  id              Int          @id @default(autoincrement())
  scheduleNumber  String       @unique // PM-01
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  title           String
  category        String       // "HVAC", "Plumbing", "Fire Safety", "Elevator"
  vendor          String
  frequency       String       // "Monthly", "Quarterly", "Semi-Annual", "Annual"
  nextDue         DateTime
  costCap         Decimal      @db.Decimal(10, 2) @default(500)
  status          String       @default("Scheduled")

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([propertyId])
  @@index([nextDue])
}

model PropertyDocument {
  id              Int          @id @default(autoincrement())
  propertyId      Int
  property        Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  name            String
  category        String       // "Floor Plans", "Inspection Reports", "Insurance"
  fileUrl         String
  uploadedBy      String

  createdAt       DateTime     @default(now())

  @@index([propertyId])
}

model MessageThread {
  id              Int          @id @default(autoincrement())
  subject         String?
  propertyId      Int?
  participant1Id  Int
  participant2Id  Int
  lastMessageAt   DateTime     @default(now())

  messages        Message[]

  createdAt       DateTime     @default(now())

  @@index([participant1Id])
  @@index([participant2Id])
}

model Message {
  id              Int          @id @default(autoincrement())
  threadId        Int
  thread          MessageThread @relation(fields: [threadId], references: [id], onDelete: Cascade)
  senderId        Int
  content         String       @db.Text
  attachmentUrls  String?      // JSON stringified array of URLs
  isRead          Boolean      @default(false)

  createdAt       DateTime     @default(now())

  @@index([threadId])
  @@index([senderId])
}
```

---

## 6. Standardized Error Handling & HTTP Status Codes

The backend guarantees a consistent error structure for all failures:

```typescript
// Standard Error Response Schema
interface ApiErrorResponse {
  success: false;
  error: {
    code: string;         // e.g. "VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"
    message: string;      // Human-readable message
    details?: unknown;    // Zod validation field issues or stack trace in dev
  };
}
```

| HTTP Code | Error Code | Trigger Condition |
| :--- | :--- | :--- |
| **`400 Bad Request`** | `VALIDATION_ERROR` | Request payload fails Zod validation or malformed JSON. |
| **`401 Unauthorized`** | `AUTH_TOKEN_MISSING` / `INVALID_TOKEN` | Bearer token is missing, expired, or invalid. |
| **`403 Forbidden`** | `PERMISSION_DENIED` | User role or RBAC matrix does not permit this action. |
| **`404 Not Found`** | `RESOURCE_NOT_FOUND` | Queried ID does not exist in the database. |
| **`409 Conflict`** | `RESOURCE_CONFLICT` | Unique constraint violation (e.g. duplicate email, unitNumber). |
| **`500 Internal Error`**| `INTERNAL_SERVER_ERROR`| Unhandled runtime exceptions caught by `error.middleware.ts`. |
