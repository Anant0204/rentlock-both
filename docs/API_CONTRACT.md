# RentLock REST API Specification & Contract

## 1. Protocol & Architecture Conventions
* **Base URL:** `https://api.rentlock.com/api/v1` (Local: `http://localhost:5000/api/v1`)
* **Transport:** HTTPS only.
* **Content-Type:** `application/json` for all request and response bodies (or `multipart/form-data` for file uploads).
* **Authentication Header:** Standard Bearer Token:
  ```http
  Authorization: Bearer <jwt_access_token>
  ```
* **Unified Response Format:**
  ```json
  {
    "success": true,
    "data": { ... },
    "message": "Optional human-readable confirmation"
  }
  ```
* **Unified Error Response Format:**
  ```json
  {
    "success": false,
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Invalid email address format",
      "details": [
        { "field": "email", "issue": "Must be a valid email" }
      ]
    }
  }
  ```

---

## 2. Authentication API (`/api/v1/auth`)

### 2.1 User Login
* **Endpoint:** `POST /api/v1/auth/login`
* **Access:** Public
* **Description:** Authenticates any persona (`admin`, `manager`, `owner`, `tenant`) and returns JWT tokens with effective RBAC permissions.
* **Zod Request Schema:**
```typescript
export const loginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['admin', 'manager', 'owner', 'tenant']).optional(),
});
```
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": 3,
      "email": "sarah.jenkins@rentlock.com",
      "name": "Sarah Jenkins",
      "role": "manager",
      "phone": "+1 (555) 234-5678",
      "avatarUrl": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150"
    },
    "permissions": {
      "canViewTenants": true,
      "canAddTenants": true,
      "canEditTenants": true,
      "canDeleteTenants": false,
      "canViewProperties": true,
      "canAddProperties": false,
      "canEditProperties": true,
      "canDeleteProperties": false,
      "isCustomOverride": false
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "d8e3f2a1b9c7..."
    }
  }
}
```

### 2.2 Get Current Profile
* **Endpoint:** `GET /api/v1/auth/me`
* **Access:** Authenticated

### 2.3 User Logout
* **Endpoint:** `POST /api/v1/auth/logout`
* **Access:** Authenticated
* **Request Payload:** `{ "refreshToken": "..." }`

### 2.4 Forgot Password
* **Endpoint:** `POST /api/v1/auth/forgot-password`
* **Access:** Public
* **Request Payload:** `{ "email": "user@rentlock.com" }`
* **Response:** `{ "success": true, "message": "Password reset link sent to your registered email." }`

### 2.5 Reset Password
* **Endpoint:** `POST /api/v1/auth/reset-password`
* **Access:** Public
* **Request Payload:** `{ "token": "reset_token_xxx", "newPassword": "securePassword123" }`
* **Response:** `{ "success": true, "message": "Password has been successfully updated." }`

---

## 3. Properties API (`/api/v1/properties`)

### 3.1 List All Properties
* **Endpoint:** `GET /api/v1/properties`
* **Access:** Evaluated against `canViewProperties`
* **Query Parameters:** `page`, `limit`, `city`, `search`
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": 1,
        "name": "Sunrise Residency",
        "type": "Multi-Family Residential",
        "address": "142 Ocean Avenue",
        "city": "Brooklyn",
        "state": "NY",
        "zipCode": "11201",
        "yearBuilt": 2019,
        "imageUrl": "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?w=600",
        "totalUnits": 36,
        "occupiedUnits": 34,
        "occupancyRate": 94.4,
        "monthlyRevenue": 63000.00,
        "manager": { "id": 3, "name": "Sarah Jenkins", "email": "sarah.jenkins@rentlock.com" },
        "owner": { "id": 2, "name": "Claire Bennett", "email": "owner@rentlock.com" }
      }
    ],
    "pagination": { "total": 1, "page": 1, "pages": 1 }
  }
}
```

### 3.2 Create Property
* **Endpoint:** `POST /api/v1/properties`
* **Access:** Evaluated against `canAddProperties`
* **Zod Schema:**
```typescript
export const createPropertySchema = z.object({
  name: z.string().min(3, "Property name is required"),
  type: z.string().default("Multi-Family Residential"),
  address: z.string().min(5, "Valid street address required"),
  city: z.string().min(2),
  state: z.string().length(2, "2-letter state code e.g. NY"),
  zipCode: z.string().regex(/^\d{5}(-\d{4})?$/, "Valid US ZIP code required"),
  yearBuilt: z.number().int().min(1800).max(2030).optional(),
  imageUrl: z.string().url().optional(),
  amenities: z.array(z.string()).optional(),
  managerId: z.number().int().optional(),
  ownerId: z.number().int().optional(),
});
```

### 3.3 Get Property Detail
* **Endpoint:** `GET /api/v1/properties/:id`
* **Access:** Evaluated against `canViewProperties`

### 3.4 Update Property
* **Endpoint:** `PUT /api/v1/properties/:id`
* **Access:** Evaluated against `canEditProperties`

### 3.5 Delete / Archive Property
* **Endpoint:** `DELETE /api/v1/properties/:id`
* **Access:** Evaluated against `canDeleteProperties`
* **Enforced Safeguard:** Fails with `409 Conflict` if property has occupied units or active signed leases.

### 3.6 Upload Property Document
Used by `ManagerPropertyDetail.jsx` (`uploadPropertyFile`).
* **Endpoint:** `POST /api/v1/properties/:id/documents`
* **Access:** `admin`, `manager`
* **Content-Type:** `multipart/form-data`
* **Form Fields:** `file` (binary), `category` (e.g., `'Floor Plans'`, `'Certificates'`, `'Inspection Reports'`)
* **Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "id": "FIL-173167890",
    "name": "Fire_Safety_Inspection_2026.pdf",
    "category": "Inspection Reports",
    "fileUrl": "https://storage.rentlock.com/properties/1/docs/fire_safety.pdf",
    "uploadedAt": "2026-11-16T10:00:00Z",
    "uploadedBy": "Sarah Jenkins"
  }
}
```

### 3.7 List Property Documents
* **Endpoint:** `GET /api/v1/properties/:id/documents`
* **Access:** `admin`, `manager`, `owner`
* **Response:** Returns list of attached building files and legal documents.

---

## 4. Units API (`/api/v1/units`)

### 4.1 List Units
* **Endpoint:** `GET /api/v1/units`
* **Query Parameters:** `propertyId`, `status` (`Occupied`, `Vacant`, `Maintenance`), `search`

### 4.2 Create Unit
* **Endpoint:** `POST /api/v1/units`
* **Zod Schema:**
```typescript
export const createUnitSchema = z.object({
  propertyId: z.number().int(),
  unitNumber: z.string().min(1, "Unit number required e.g. 'A-101'"),
  floor: z.number().int().default(1),
  bedrooms: z.number().int().min(0).max(10),
  bathrooms: z.number().min(0.5).max(10),
  sqft: z.number().int().positive(),
  rentAmount: z.number().positive("Rent must be positive decimal"),
  depositAmount: z.number().nonnegative(),
  status: z.enum(['Occupied', 'Vacant', 'Maintenance', 'Reserved']).default('Vacant'),
});
```

### 4.3 Get Unit Detail
* **Endpoint:** `GET /api/v1/units/:id`

### 4.4 Update Unit
* **Endpoint:** `PUT /api/v1/units/:id`

### 4.5 Delete / Archive Unit
* **Endpoint:** `DELETE /api/v1/units/:id`

---

## 5. Tenants API (`/api/v1/tenants`)

### 5.1 List Tenants Roster
* **Endpoint:** `GET /api/v1/tenants`
* **Access:** Evaluated against `canViewTenants`
* **Query Parameters:** `propertyId`, `status`, `search`

### 5.2 Onboard New Tenant
* **Endpoint:** `POST /api/v1/tenants`
* **Access:** Evaluated against `canAddTenants`
* **Zod Schema:**
```typescript
export const createTenantSchema = z.object({
  name: z.string().min(2, "Full legal name required"),
  email: z.string().email("Valid email required"),
  phone: z.string().regex(/^\+?[\d\s\-()]{10,20}$/, "Valid phone number required"),
  propertyId: z.number().int(),
  unitId: z.number().int().optional(),
  status: z.enum(['Active', 'Pending', 'Notice_Given']).default('Active'),
  emergencyContact: z.string().optional(),
  vehiclePlate: z.string().optional(),
  moveInDate: z.string().datetime().optional(),
  createPortalLogin: z.boolean().default(true),
});
```

### 5.3 Get Tenant Profile
* **Endpoint:** `GET /api/v1/tenants/:id`
* **Access:** Evaluated against `canViewTenants`

### 5.4 Edit Tenant Profile
* **Endpoint:** `PUT /api/v1/tenants/:id`
* **Access:** Evaluated against `canEditTenants`

### 5.5 Delete / Archive Tenant
* **Endpoint:** `DELETE /api/v1/tenants/:id`
* **Access:** Evaluated against `canDeleteTenants`
* **Audit Trail:** Generates mandatory `AuditLog` entry.

---

## 6. Owners Directory API (`/api/v1/owners`)
Used by `src/pages/owners/OwnerList.jsx` and `OwnerDetail.jsx`.

### 6.1 List Owners
* **Endpoint:** `GET /api/v1/owners`
* **Access:** `admin`

### 6.2 Create Owner
* **Endpoint:** `POST /api/v1/owners`
* **Zod Schema:**
```typescript
export const createOwnerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string(),
  entityName: z.string().optional(),
  distributionMethod: z.enum(['Direct Deposit (ACH)', 'Wire Transfer', 'Paper Check']).default('Direct Deposit (ACH)'),
  bankAccountMasked: z.string().optional(),
  propertiesAssigned: z.array(z.number().int()).optional(),
});
```

### 6.3 Update Owner
* **Endpoint:** `PUT /api/v1/owners/:id`

### 6.4 Delete Owner
* **Endpoint:** `DELETE /api/v1/owners/:id`

---

## 7. Managers Directory API (`/api/v1/managers`)
Used by `src/pages/managers/ManagerList.jsx` and `ManagerDetail.jsx`.

### 7.1 List Managers
* **Endpoint:** `GET /api/v1/managers`
* **Access:** `admin`

### 7.2 Create Manager
* **Endpoint:** `POST /api/v1/managers`
* **Zod Schema:**
```typescript
export const createManagerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string(),
  title: z.string().default("Property Manager"),
  spendingLimit: z.number().nonnegative().default(1000),
  propertiesAssigned: z.array(z.number().int()).optional(),
});
```

### 7.3 Update Manager
* **Endpoint:** `PUT /api/v1/managers/:id`

### 7.4 Delete Manager
* **Endpoint:** `DELETE /api/v1/managers/:id`

---

## 8. Leases API (`/api/v1/leases`)

### 8.1 List Leases
* **Endpoint:** `GET /api/v1/leases`
* **Access:** `admin`, `manager`, `owner`

### 8.2 Draft New Lease
* **Endpoint:** `POST /api/v1/leases`
* **Zod Schema:**
```typescript
export const createLeaseSchema = z.object({
  propertyId: z.number().int(),
  unitId: z.number().int(),
  tenantId: z.number().int(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  monthlyRent: z.number().positive(),
  securityDeposit: z.number().nonnegative(),
  termsText: z.string().optional(),
});
```
* **Enforced Safeguard:** Fails with `409 Conflict` if target unit has an active overlapping lease.

### 8.3 Get Lease Detail
* **Endpoint:** `GET /api/v1/leases/:id`

### 8.4 Countersign & Execute Lease
* **Endpoint:** `PATCH /api/v1/leases/:id/sign`
* **Request Payload:** `{ "signatureData": "base64...", "legalName": "Robert King" }`
* **Effect:** Status transitions to `Active`. Unit status updates to `Occupied`.

### 8.5 Terminate Lease
* **Endpoint:** `PATCH /api/v1/leases/:id/terminate`
* **Request Payload:** `{ "terminationDate": "2026-12-31", "reason": "Lease ended" }`

---

## 9. Invoices & Billing API (`/api/v1/invoices`)

### 9.1 List Invoices
* **Endpoint:** `GET /api/v1/invoices`
* **Query Parameters:** `tenantId`, `status` (`Pending`, `Paid`, `Overdue`), `propertyId`, `page`

### 9.2 Create Invoice
* **Endpoint:** `POST /api/v1/invoices`
* **Zod Schema:**
```typescript
export const createInvoiceSchema = z.object({
  tenantId: z.number().int(),
  unitId: z.number().int(),
  description: z.string().min(3),
  amount: z.number().positive(),
  dueDate: z.string().datetime(),
});
```

### 9.3 Record / Process Payment
* **Endpoint:** `POST /api/v1/invoices/:id/pay`
* **Zod Schema:**
```typescript
export const payInvoiceSchema = z.object({
  amountPaid: z.number().positive(),
  paymentMethod: z.enum(['Stripe Card', 'ACH Direct', 'Manual Check', 'Cash Drawer']),
  referenceNotes: z.string().optional(),
  idempotencyKey: z.string().uuid().optional(),
});
```

### 9.4 Void Invoice
* **Endpoint:** `PATCH /api/v1/invoices/:id/void`
* **Request Payload:** `{ "voidReason": "Duplicate billing error" }`

### 9.5 Receipts & Cash Drawer Audit
Used by `src/pages/billing/Receipts.jsx` and `Collections.jsx` (`receiptsAudit`).
* **Endpoint:** `GET /api/v1/billing/receipts`
* **Access:** `admin`, `manager`
* **Query Parameters:** `method`, `status`, `search`
* **Response:** Returns posted transaction receipts (`RCT-xxxx`, `CSH-xxxx`), cashier notes, and allocation history.

### 9.6 Reverse / Void Receipt
Used by `Receipts.jsx` (`handleReverse`).
* **Endpoint:** `POST /api/v1/billing/receipts/:id/reverse`
* **Access:** `admin`
* **Request Payload:** `{ "reason": "Bank return / NSF or cashier correction" }`
* **Effect:** Status transitions to `Voided`, associated invoice balance restored, audit trail appended.

### 9.7 General Ledger & Account Balances
Used by `src/pages/billing/PaymentLedger.jsx`.
* **Endpoint:** `GET /api/v1/billing/ledger`
* **Access:** `admin`, `manager`, `owner`
* **Query Parameters:** `propertyId`, `startDate`, `endDate`, `type`
* **Response:** Unified debit/credit stream of rent debits, collections, fee concessions, and security deposit draws.

### 9.8 Post General Ledger Adjustment
Used by `PaymentLedger.jsx` (`Post Ledger Adjustment` drawer).
* **Endpoint:** `POST /api/v1/billing/adjustments`
* **Access:** `admin`
* **Zod Schema:**
```typescript
export const ledgerAdjustmentSchema = z.object({
  tenantId: z.number().int(),
  propertyId: z.number().int(),
  type: z.enum(['Credit (Concession)', 'Late Fee Waiver', 'Debit Charge', 'Security Deposit Credit']),
  amount: z.number().positive(),
  reason: z.string().min(5, "Mandatory justification for ledger adjustment"),
});
```

### 9.9 Security Deposits Escrow List
Used by `src/pages/billing/SecurityDeposits.jsx` (`securityDeposits`).
* **Endpoint:** `GET /api/v1/billing/security-deposits`
* **Access:** `admin`, `manager`
* **Query Parameters:** `status` (`Held in Escrow`, `Disposition Due`, `Refunded`), `propertyId`
* **Response:** Returns tenant security deposits, escrow account IDs, accrued interest, and turnover disposition status.

### 9.10 Itemize & Deduct Security Deposit
Used by `SecurityDeposits.jsx` (`Itemize Deductions` modal).
* **Endpoint:** `POST /api/v1/billing/security-deposits/:id/deduct`
* **Access:** `admin`
* **Zod Schema:**
```typescript
export const deductDepositSchema = z.object({
  proposedDeduction: z.number().nonnegative(),
  deductionReason: z.string().min(5),
  linkedInvoicePdf: z.string().optional(),
});
```

### 9.11 Refund / Settle Security Deposit
Used by `SecurityDeposits.jsx` (`Refund Deposit` action).
* **Endpoint:** `POST /api/v1/billing/security-deposits/:id/refund`
* **Access:** `admin`
* **Request Payload:** `{ "refundMethod": "Direct Deposit (ACH)" | "Check", "dispositionNotes": "Full refund released" }`

---

## 10. Expenses API (`/api/v1/expenses`)
Used by `src/pages/expenses/ExpenseList.jsx` and `AddExpense.jsx` (`mockExpenses.js`).

### 10.1 List Expenses
* **Endpoint:** `GET /api/v1/expenses`
* **Access:** `admin`, `manager`, `owner`
* **Query Parameters:** `propertyId`, `category`, `isPaid`

### 10.2 Create Expense
* **Endpoint:** `POST /api/v1/expenses`
* **Zod Schema:**
```typescript
export const createExpenseSchema = z.object({
  propertyId: z.number().int(),
  vendorId: z.number().int().optional(),
  category: z.string().min(2), // e.g. "HVAC Maintenance", "Landscaping"
  description: z.string().min(3),
  amount: z.number().positive(),
  date: z.string().datetime().optional(),
  isPaid: z.boolean().default(false),
});
```

### 10.3 Update Expense
* **Endpoint:** `PUT /api/v1/expenses/:id`

### 10.4 Delete / Void Expense
* **Endpoint:** `DELETE /api/v1/expenses/:id`

---

## 11. Maintenance & Work Orders API (`/api/v1/maintenance`)

### 11.1 List Tickets
* **Endpoint:** `GET /api/v1/maintenance`
* **Query Parameters:** `propertyId`, `status`, `priority`, `search`

### 11.2 Create Work Order Ticket
* **Endpoint:** `POST /api/v1/maintenance`
* **Access:** `admin`, `manager`, `tenant`
* **Zod Schema:**
```typescript
export const createTicketSchema = z.object({
  propertyId: z.number().int(),
  unitId: z.number().int().optional(),
  tenantId: z.number().int().optional(),
  title: z.string().min(5),
  description: z.string().min(10),
  category: z.enum(['Plumbing', 'Electrical', 'Heating', 'Appliances', 'Structural', 'General']),
  priority: z.enum(['Low', 'Medium', 'High', 'Emergency']).default('Medium'),
});
```

### 11.3 Triage & Update Work Order
* **Endpoint:** `PATCH /api/v1/maintenance/:id/triage`
* **Zod Schema:**
```typescript
export const triageTicketSchema = z.object({
  status: z.enum(['Open', 'In_Progress', 'Pending_Approval', 'Resolved', 'Closed']),
  costEstimate: z.number().nonnegative().optional(),
  assignedStaffId: z.number().int().optional(),
});
```
* **Business Safeguard:** If `costEstimate > 1000` (Manager Approval Cap) and user is a Manager, `status` automatically escalates to `Pending_Approval`.

### 11.4 Admin Approve Work Order Spending
* **Endpoint:** `PATCH /api/v1/maintenance/:id/approve`
* **Access:** `admin` only. Sets `adminApproved = true` and updates status to `In_Progress`.

### 11.5 List Preventive Maintenance Schedules
Used by `ComplaintBoard.jsx` (`preventiveSchedules` tab).
* **Endpoint:** `GET /api/v1/maintenance/preventive`
* **Access:** `admin`, `manager`
* **Query Parameters:** `propertyId`, `frequency`, `search`
* **Response:** Returns recurring maintenance schedules (e.g., HVAC service, elevator inspections, fire safety tests).

### 11.6 Create Preventive Maintenance Schedule
Used by `ComplaintBoard.jsx` (`handleCreatePM`).
* **Endpoint:** `POST /api/v1/maintenance/preventive`
* **Access:** `admin`, `manager`
* **Zod Schema:**
```typescript
export const createPreventiveScheduleSchema = z.object({
  propertyId: z.number().int(),
  title: z.string().min(5, "Title is required"),
  category: z.string(),
  vendor: z.string().min(2),
  frequency: z.enum(['Monthly', 'Quarterly', 'Semi-Annual', 'Annual']),
  nextDue: z.string().datetime(),
  costCap: z.number().nonnegative().default(500),
  reminders: z.array(z.number().int()).default([30, 7]),
});
```

### 11.7 Update Preventive Schedule
* **Endpoint:** `PUT /api/v1/maintenance/preventive/:id`
* **Access:** `admin`, `manager`

### 11.8 Delete Preventive Schedule
* **Endpoint:** `DELETE /api/v1/maintenance/preventive/:id`
* **Access:** `admin`

---

## 12. Operations & Facilities API (`/api/v1/operations`)

### 12.1 Vendors (`/api/v1/operations/vendors`)
* `GET    /api/v1/operations/vendors` — List verified vendors & insurance statuses
* `POST   /api/v1/operations/vendors` — Add new contractor / payee
* `DELETE /api/v1/operations/vendors/:id` — Archive vendor
* `POST   /api/v1/operations/vendors/:id/pay` — Authorize invoice disbursement

### 12.2 Parking (`/api/v1/operations/parking`)
* `GET    /api/v1/operations/parking` — Stalls list & occupancy
* `POST   /api/v1/operations/parking` — Add new parking slot
* `PATCH  /api/v1/operations/parking/:id/assign` — Assign stall to resident + plate
* `PATCH  /api/v1/operations/parking/:id/vacate` — Vacate stall
* `DELETE /api/v1/operations/parking/:id` — Delete stall

### 12.3 Visitors (`/api/v1/operations/visitors`)
* `GET   /api/v1/operations/visitors` — Active digital visitor passes
* `POST  /api/v1/operations/visitors` — Issue digital pass (guest name, host unit, expiry)
* `PATCH /api/v1/operations/visitors/:id/checkout` — Mark guest departed

### 12.4 Staff Shift Attendance (`/api/v1/operations/staff`)
* `GET   /api/v1/operations/staff` — Staff roster & clearance keys
* `POST  /api/v1/operations/staff` — Add new building staff member
* `PATCH /api/v1/operations/staff/:id/shift` — Toggle shift status (`On_Duty` / `Off_Duty`)
* `DELETE /api/v1/operations/staff/:id` — Remove staff record

### 12.5 Communications & Broadcasts (`/api/v1/operations/communications`)
* `GET    /api/v1/operations/communications` — Broadcast history
* `POST   /api/v1/operations/communications` — Publish building announcement / SMS
* `DELETE /api/v1/operations/communications/:id` — Delete announcement

---

## 13. Owner Financial Portal API (`/api/v1/portal/owner`)
Replaces `src/data/ownerPortalData.js` and powers `OwnerOverview.jsx`, `OwnerDisbursements.jsx`, `OwnerRecords.jsx`.

### 13.1 Get Owner Overview & Cash Summary
* **Endpoint:** `GET /api/v1/portal/owner/overview`
* **Access:** `owner` (scoped to owned properties)
* **Response:** Returns net operating income, rent collected, operating expenses, and cash held in reserve.

### 13.2 List Owner Disbursements
* **Endpoint:** `GET /api/v1/portal/owner/disbursements`
* **Response:** Returns list of monthly distributions transferred to the owner's bank account with transaction reference numbers.

### 13.3 List Owner Tax & Legal Documents
* **Endpoint:** `GET /api/v1/portal/owner/documents`
* **Response:** Returns downloadable 1099 tax forms, year-end financial bundles, and insurance policies.

### 13.4 Log Owner Document Download
Used by `OwnerRecords.jsx` (`logOwnerRecordDownload`).
* **Endpoint:** `POST /api/v1/portal/owner/documents/:id/download-log`
* **Access:** `owner`
* **Response:** `{ "success": true, "message": "Download audit recorded" }`

---

## 14. Tenant Portal API (`/api/v1/portal/tenant`)
Replaces `src/data/tenantPortalData.js` and powers `TenantHome.jsx`, `TenantPay.jsx`, `TenantWorkOrder.jsx`.

### 14.1 Get Tenant Household Balance Summary
* **Endpoint:** `GET /api/v1/portal/tenant/balance`
* **Access:** `tenant` (scoped to authenticated user's unit)
* **Response:** Returns current amount due, upcoming due date, active lease details, and security deposit held in escrow.

### 14.2 Submit Tenant Online Payment
* **Endpoint:** `POST /api/v1/portal/tenant/pay`
* **Zod Schema:**
```typescript
export const tenantPaymentSchema = z.object({
  invoiceId: z.number().int(),
  amount: z.number().positive(),
  paymentMethod: z.enum(['bank_checking_4821', 'bank_savings_1190', 'card_visa_9012']),
  isAutopayEnabled: z.boolean().default(false),
});
```

### 14.3 Submit Tenant Work Order
* **Endpoint:** `POST /api/v1/portal/tenant/work-order`
* **Zod Schema:**
```typescript
export const tenantWorkOrderSchema = z.object({
  category: z.enum(['Plumbing', 'Heating / AC', 'Electrical', 'Appliances', 'Other']),
  issueLocation: z.string(), // e.g. "Sunrise Residency · Unit A-204 (Kitchen)"
  accessTime: z.enum(['Morning (8 AM – 12 PM)', 'Afternoon (12 PM – 4 PM)', 'After 2 PM (2 PM – 6 PM)', 'Anytime during business hours']),
  description: z.string().min(10),
  photoUrls: z.array(z.string().url()).optional(),
});
```

---

## 15. Manager Workspace API (`/api/v1/portal/manager`)
Replaces `src/data/managerWorkspaceData.js` and powers `ManagerHome.jsx`, `ManagerSchedule.jsx`, `ManagerPropertyDetail.jsx`.

### 15.1 Get Manager Overview Dashboard
* **Endpoint:** `GET /api/v1/portal/manager/overview`
* **Access:** `manager` (scoped to assigned properties)
* **Response:** Returns open work orders count, pending turnovers, unread messages, and assigned properties summary.

### 15.2 Get Manager Calendar & Schedule
* **Endpoint:** `GET /api/v1/portal/manager/schedule`
* **Response:** Returns inspection schedules, contractor site visits, move-in/move-out events.

### 15.3 Update Property Access & Security Notes
* **Endpoint:** `PUT /api/v1/portal/manager/properties/:id/access-notes`
* **Request Payload:** `{ "accessNotes": "Gate keycode #4820. Lockbox on side basement entrance." }`

### 15.4 Add Private Tenant Note
* **Endpoint:** `POST /api/v1/portal/manager/tenants/:id/notes`
* **Request Payload:** `{ "noteText": "Resident requested parking stall change next month." }`

---

## 16. In-App Direct Messaging API (`/api/v1/messages`)
Powers `TenantMessages.jsx` and `ManagerMessages.jsx`.

### 16.1 List Message Threads
* **Endpoint:** `GET /api/v1/messages/threads`
* **Access:** `manager`, `tenant`
* **Response:** Returns active conversation threads with last message snippet, timestamp, and unread badge count.

### 16.2 Get Thread Messages
* **Endpoint:** `GET /api/v1/messages/threads/:threadId`
* **Response:** Returns chronological messages within the thread.

### 16.3 Send Direct Message
* **Endpoint:** `POST /api/v1/messages`
* **Zod Schema:**
```typescript
export const sendMessageSchema = z.object({
  threadId: z.number().int().optional(), // Creates new if omitted
  recipientId: z.number().int(),
  content: z.string().min(1, "Message cannot be empty"),
  attachmentUrls: z.array(z.string().url()).optional(),
});
```

### 16.4 Mark Thread as Read
* **Endpoint:** `PATCH /api/v1/messages/threads/:threadId/read`

---

## 17. Governance & RBAC API (`/api/v1/settings`)

### 17.1 Get Effective RBAC Permissions
* **Endpoint:** `GET /api/v1/settings/rbac/:userKey`
* **Access:** `admin`

### 17.2 Save User Permissions Override
* **Endpoint:** `PUT /api/v1/settings/rbac/user/:email`
* **Access:** `admin` only
* **Zod Schema:**
```typescript
export const updateRbacSchema = z.object({
  permissions: z.object({
    canViewTenants: z.boolean(),
    canAddTenants: z.boolean(),
    canEditTenants: z.boolean(),
    canDeleteTenants: z.boolean(),
    canViewProperties: z.boolean(),
    canAddProperties: z.boolean(),
    canEditProperties: z.boolean(),
    canDeleteProperties: z.boolean(),
  }),
  reason: z.string().min(10, "Mandatory audit reason required (minimum 10 characters)"),
});
```
* **Effect:** Updates `UserPermission` table and automatically records an `AuditLog` row.

### 17.3 Reset User to Role Tier Defaults
* **Endpoint:** `POST /api/v1/settings/rbac/user/:email/reset`
* **Access:** `admin` only

### 17.4 List Governance Audit Trail
* **Endpoint:** `GET /api/v1/settings/audit-logs`
* **Access:** `admin` only
* **Query Parameters:** `page`, `limit`, `search`
* **Response:** Returns immutable audit trail records with actor, timestamp, action, before/after values, and reason.

---

## 18. Reports & Analytics API (`/api/v1/reports`)
Powers `ReportsDashboard.jsx` and replaces `mockReports`.

### 18.1 Executive Summary Metrics
* **Endpoint:** `GET /api/v1/reports/summary`
* **Response:** Total portfolio NOI, overall occupancy %, total collected rent, total outstanding receivables, active work orders count.

### 18.2 Revenue By Month
* **Endpoint:** `GET /api/v1/reports/revenue-by-month`
* **Response:** 12-month rolling data: `[{ "month": "Jan", "revenue": 62000, "collected": 61200 }]`.

### 18.3 Occupancy By Property
* **Endpoint:** `GET /api/v1/reports/occupancy`
* **Response:** Per-building occupancy percentages and vacant unit breakdown.

### 18.4 Expense By Category
* **Endpoint:** `GET /api/v1/reports/expenses-by-category`
* **Response:** Aggregates by `HVAC`, `Plumbing`, `Utilities`, `Insurance`, `Taxes`.

### 18.5 Collection Efficiency Rate
Powers `ReportsDashboard.jsx` and `Collections.jsx` (`reportService.getCollectionEfficiency`).
* **Endpoint:** `GET /api/v1/reports/collection-efficiency`
* **Response:**
```json
{
  "success": true,
  "data": {
    "overallRate": 96.2,
    "onTimePaymentRate": 91.5,
    "lateFeeRecovered": 4200.00,
    "averageDaysToCollect": 3.8
  }
}
```

---

## 19. Universal Global Search API (`/api/v1/search`)
Powers the universal search bar in the top navigation bar (`Navbar.jsx` / `SearchContext.jsx`).

### 19.1 Multi-Entity Search
* **Endpoint:** `GET /api/v1/search`
* **Access:** Authenticated
* **Query Parameters:** `q` (minimum 2 characters)
* **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "properties": [
      { "id": 1, "name": "Sunrise Residency", "address": "142 Ocean Avenue, Brooklyn" }
    ],
    "units": [
      { "id": 101, "unitNumber": "A-204", "propertyName": "Sunrise Residency" }
    ],
    "tenants": [
      { "id": 4, "name": "Rebecca Miller", "unit": "A-204", "email": "rebecca@rentlock.com" }
    ],
    "invoices": [
      { "id": "INV-2026-001", "month": "November 2026", "tenantName": "Rebecca Miller", "amount": 1950 }
    ],
    "tickets": [
      { "id": "TKT-4902", "title": "Kitchen faucet leaking", "priority": "Medium" }
    ]
  }
}
```
