# RentLock Domain Business Rules & Operational Safeguards

This document defines the strict validation criteria, domain business logic, access constraints, and state transition rules that the backend service layer must enforce.

---

## 1. Authentication & Credential Safeguards
1. **Password Standards:**
   - Minimum length: 8 characters.
   - Hashing: Must be hashed using `bcrypt` with a minimum salt work factor of 12 before writing to MySQL. Plaintext passwords must never be logged or persisted.
2. **JWT Lifecycle:**
   - Access Token: Maximum lifetime of 1 hour (`1h`).
   - Refresh Token: Maximum lifetime of 7 days (`7d`).
   - Revocation: Terminating a session from Admin Settings invalidates refresh tokens for that user ID.
3. **Account Scope Assignment:**
   - Every user has a primary `role` (`admin`, `manager`, `owner`, `tenant`).
   - Managers must be linked to properties via `managerId`.
   - Owners must be linked to properties via `ownerId`.
   - Tenants must be linked to a single unit via `unitId`.

---

## 2. Core RBAC & Permission Governance Rules
As simplified in the frontend settings, granular authorization centers on two primary domain aggregates: **Tenants** and **Properties**.

### Permission Evaluation Matrix:
```
                                User Request Action
                                         │
                        Is user Super Admin (admin)?
                                ├── YES ──► ALLOW ACTION (Full Override)
                                └── NO
                                         │
                        Does user have custom UserPermission override?
                                ├── YES ──► Evaluate custom boolean flag
                                └── NO  ──► Evaluate role baseline default
```

### Capability Definitions:
| Permission Key | What It Controls | Baseline Defaults |
| :--- | :--- | :--- |
| **`canViewTenants`** | Read access to `/api/v1/tenants` roster and profiles | `admin`: True, `manager`: True, `owner`: True, `tenant`: False |
| **`canAddTenants`** | Create new resident profiles and assign units | `admin`: True, `manager`: True, `owner`: False, `tenant`: False |
| **`canEditTenants`** | Update contact details, unit notes, emergency contacts | `admin`: True, `manager`: True, `owner`: False, `tenant`: False |
| **`canDeleteTenants`**| Soft delete or archive tenant records from roster | `admin`: True, `manager`: False, `owner`: False, `tenant`: False |
| **`canViewProperties`**| Read access to `/api/v1/properties` and unit catalogs | `admin`: True, `manager`: True, `owner`: True, `tenant`: False |
| **`canAddProperties`** | Register and create new property building entities | `admin`: True, `manager`: False, `owner`: False, `tenant`: False |
| **`canEditProperties`**| Modify specs, unit counts, amenities, floor plans | `admin`: True, `manager`: True, `owner`: False, `tenant`: False |
| **`canDeleteProperties`**| Archive or remove building entities from portfolio | `admin`: True, `manager`: False, `owner`: False, `tenant`: False |

---

## 3. Properties, Units & Occupancy Integrity Rules
1. **Unique Identification:**
   - Unit numbers must be unique within the same building (`@@unique([propertyId, unitNumber])`). Unit "101" can exist in Building A and Building B, but never twice in Building A.
2. **Automated Occupancy Synchronization:**
   - A unit's `status` must automatically synchronize with active tenancy:
     - When a tenant is assigned to a unit with an `Active` lease, the unit status automatically transitions to `Occupied`.
     - When a lease ends or is terminated and tenant moves out, the unit status transitions to `Vacant` or `Maintenance`.
3. **Property Deletion Safeguard:**
   - A property cannot be deleted if it has active leases or occupied units. All active leases must be terminated or units transferred before a property can be archived.

---

## 4. Tenant Onboarding & Lifecycle Rules
1. **Unique Email Requirement:**
   - Every tenant must have a globally unique email address.
2. **Unit Assignment Constraints:**
   - A tenant cannot be assigned to a unit that is currently in `Maintenance` status.
   - If a unit is already `Occupied`, assigning another tenant marks the new tenant as a co-occupant or requires verification.
3. **Move-in / Move-out Validation:**
   - `moveOutDate` cannot be earlier than `moveInDate`.

---

## 5. Leasing & Contract Integrity Rules
1. **Overlap Prevention (Critical Invariant):**
   - Two leases for the **same unit** cannot have overlapping date ranges if both are in `Active` status. The service layer must query:
     ```typescript
     const conflict = await prisma.lease.findFirst({
       where: {
         unitId,
         status: 'Active',
         AND: [
           { startDate: { lte: newEndDate } },
           { endDate: { gte: newStartDate } },
         ],
       },
     });
     if (conflict) throw new ConflictException("Unit already has an active lease for this date range");
     ```
2. **Financial Terms Invariance:**
   - `monthlyRent` and `securityDeposit` must be positive decimal numbers greater than zero.
   - Once a lease is marked `Active` and signed by both parties, its financial amounts are legally locked and can only be altered via an explicit lease addendum record.

---

## 6. Invoicing, Rent Billing & Payment Rules
1. **Invoice Cycle:**
   - Rent invoices are automatically generated on the 25th of each month for the upcoming calendar month, with `dueDate` set to the 1st of the month.
2. **Status Progression:**
   - `Pending` ──► `Paid` (when payment covers 100% of amount).
   - If `currentDate > dueDate` and `amountRemaining > 0`, status becomes `Overdue`.
3. **Late Fee Policy:**
   - Standard grace period: 5 days after `dueDate`.
   - On the 6th day, if unpaid, a late fee (default 5% or fixed $50) is automatically appended as a supplemental invoice line item.
4. **Payment Idempotency:**
   - Online payments processed via payment gateways must pass an `idempotencyKey` to prevent double-charging resident cards.

---

## 7. Maintenance Work Orders & Approval Limits
1. **Ticket Priority SLAs:**
   - `Emergency` (e.g. gas leak, major water burst): Immediate dispatch required; SMS alert sent to on-duty staff.
   - `High` (e.g. heater broken in winter): 24-hour response SLA.
   - `Medium` (e.g. dishwasher leak): 3-day resolution SLA.
   - `Low` (e.g. cosmetic touchup): 7-day resolution SLA.
2. **Manager Spending Limit Escalation:**
   - Property Managers have an authorized spending cap (default: $1,000 USD).
   - If a contractor's repair quote (`costEstimate`) exceeds the manager's cap, the ticket status must automatically transition to `Pending_Approval`.
   - Work cannot be marked `In_Progress` until an Admin (`Robert King`) executes digital sign-off.

---

## 8. Facility Operations, Parking & Visitor Rules
1. **Parking Stalls:**
   - A stall can only be assigned to a tenant residing in the same `propertyId`.
   - Assigned vehicle plate must follow valid state format (e.g. `NY - ABC-1234`).
   - EV charging stalls automatically add the designated utility surcharge (default: $225/mo vs $150/mo standard).
2. **Visitor Digital Passes:**
   - Every visitor pass must reference a valid `hostTenantId` residing in the building.
   - Visitor passes have an immutable `expiresAt` timestamp (default: 8:00 PM on date of issue or max 24 hours).
   - Expired passes automatically reject front desk scanner verification.
3. **Staff Shift Tracking:**
   - Toggling shift status (`On_Duty` / `Off_Duty`) updates real-time operations overview.
   - Only on-duty staff can be assigned new emergency work orders.

---

## 9. Immutable Governance & Audit Logging
1. **Audit Invariance:**
   - Every permission change, role override, property deletion, and high-value financial approval must record an `AuditLog` row.
   - Audit log rows are **append-only**. The backend must never expose `PUT`, `PATCH`, or `DELETE` endpoints for the `AuditLog` table.
2. **Mandatory Audit Reason:**
   - Any RBAC permission modification requires a non-empty `reason` string (minimum 10 characters). Requests with missing reasons must be rejected with `400 Bad Request`.
