# Band Booth — Authentication API Guide (Frontend)

API documentation for **User Registration (3-Step OTP Signup)**, **User Login**, and **Admin Login**.

- **Base URL (Local):** `http://localhost:5000/api`
- **Request Content-Type:** `application/json`
- **Protected Requests Header (for authenticated routes):** `Authorization: Bearer <token>`
- **Token Expiry:** `7d` (configured via `JWT_EXPIRES_IN`)

---

## Flow Overview

```text
User Signup (3 Steps)
  1. POST /user/auth/signup/send-otp        (email)            --> Sends 6-digit OTP (valid 10 mins)
  2. POST /user/auth/signup/verify-otp      (email, otp)       --> Verifies OTP & marks user verified
  3. POST /user/auth/signup/create-password (email, password)  --> Sets hashed password & completes signup

User Login
  POST /user/auth/login                     (email, password)  --> Returns JWT + user (role: "user")

Admin Login
  POST /admin/auth/login                    (email, password)  --> Returns JWT + user (role: "admin")
```

### Important Rules for Frontend UI
1. **Strict Role Separation:**
   - User signup & user login only allow accounts with `role = "user"`.
   - Admin login only allows accounts with `role = "admin"`.
   - Attempting to log in to the wrong portal returns **`403 Forbidden`**.
2. **OTP Behavior:**
   - OTP is valid for **10 minutes**.
   - Requesting a new OTP (`send-otp`) invalidates any previous unused registration OTPs for that email and resets verification until the new OTP is verified.
   - Users cannot call `create-password` until `verify-otp` succeeds (`403` otherwise).
3. **Email Normalization:** Emails are trimmed and lowercased automatically on the backend.

---

## 1. User Registration (3-Step Signup)

### Step 1: Send Registration OTP
Creates a pending user (`role: "user"`) if one does not exist, stores a 6-digit OTP valid for 10 minutes, and sends it to the user's email.

- **Endpoint:** `POST /api/user/auth/signup/send-otp`
- **Request Body:**
```json
{
  "email": "user@example.com"
}
```

- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP sent to email. Valid for 10 minutes."
}
```

- **Error Responses:**

| Status | Message | Meaning |
| --- | --- | --- |
| `400` | `Valid email is required` | Missing or invalid email format |
| `403` | `Access denied: user role required` | Email belongs to an `admin` account |
| `409` | `Email is already registered` | Email already completed registration; redirect to login |
| `500` | `Failed to send OTP` | Server or email provider error |

---

### Step 2: Verify Registration OTP
Verifies the 6-digit OTP submitted by the user within the 10-minute window.

- **Endpoint:** `POST /api/user/auth/signup/verify-otp`
- **Request Body:**
```json
{
  "email": "user@example.com",
  "otp": "123456"
}
```

- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP verified successfully"
}
```

- **Error Responses:**

| Status | Message | Meaning |
| --- | --- | --- |
| `400` | `Valid email is required` | Missing or invalid email format |
| `400` | `OTP is required` | Empty OTP field |
| `400` | `Invalid or expired OTP` | No active unused OTP found (prompt user to resend) |
| `400` | `OTP has expired. Please request a new one.` | OTP exceeded 10 minutes (prompt user to resend) |
| `400` | `Invalid OTP` | Wrong OTP code entered |
| `403` | `Access denied: user role required` | Email belongs to an `admin` account |
| `404` | `User not found` | Step 1 (`send-otp`) was not completed for this email |
| `409` | `Email is already registered` | User already completed registration |
| `500` | `Failed to verify OTP` | Server error |

---

### Step 3: Create Password
Sets the user's password after OTP verification and completes account registration.

- **Endpoint:** `POST /api/user/auth/signup/create-password`
- **Request Body:**
```json
{
  "email": "user@example.com",
  "password": "yourPassword123",
  "confirmPassword": "yourPassword123"
}
```
> **Note:** `confirmPassword` is optional. If included in the payload, the backend checks `password === confirmPassword`. Minimum password length is **6 characters**.

- **Success Response (`201 Created`):**
```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "id": 1,
    "email": "user@example.com",
    "role": "user"
  }
}
```
> **Frontend tip:** After `201 Created`, redirect the user to the User Login screen (or call `POST /api/user/auth/login` to obtain a JWT token).

- **Error Responses:**

| Status | Message | Meaning |
| --- | --- | --- |
| `400` | `Valid email is required` | Missing or invalid email format |
| `400` | `Password must be at least 6 characters` | Password too short or missing |
| `400` | `Passwords do not match` | `confirmPassword` was sent and does not match `password` |
| `403` | `Access denied: user role required` | Email belongs to an `admin` account |
| `403` | `Please verify your email with OTP first` | Step 2 (`verify-otp`) has not been completed |
| `404` | `User not found` | Step 1 (`send-otp`) was not completed |
| `409` | `User is already registered` | Password was already set |
| `500` | `Failed to create password` | Server error |

---

## 2. User Login

Authenticates a registered user (`role: "user"`) with email and password and returns a JWT token.

- **Endpoint:** `POST /api/user/auth/login`
- **Request Body:**
```json
{
  "email": "user@example.com",
  "password": "yourPassword123"
}
```

- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "User login successful",
  "data": {
    "token": "<jwt_token>",
    "user": {
      "id": 1,
      "email": "user@example.com",
      "role": "user"
    }
  }
}
```

- **Error Responses:**

| Status | Message | Meaning |
| --- | --- | --- |
| `400` | `Valid email is required` | Missing or invalid email format |
| `400` | `Password is required` | Missing password |
| `401` | `Invalid email or password` | Account not found or wrong password |
| `403` | `Access denied: user role required` | Account has `admin` role (must use Admin Login) |
| `403` | `Please complete your registration first` | OTP verification or password creation not finished |
| `500` | `Failed to login` | Server error |

---

## 3. Admin Login

Authenticates an admin (`role: "admin"`) with email and password and returns a JWT token.

- **Endpoint:** `POST /api/admin/auth/login`
- **Request Body:**
```json
{
  "email": "bandboothadmin@gmail.com",
  "password": "<admin_password>"
}
```

- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Admin login successful",
  "data": {
    "token": "<jwt_token>",
    "user": {
      "id": 6,
      "email": "bandboothadmin@gmail.com",
      "role": "admin"
    }
  }
}
```

- **Error Responses:**

| Status | Message | Meaning |
| --- | --- | --- |
| `400` | `Valid email is required` | Missing or invalid email format |
| `400` | `Password is required` | Missing password |
| `401` | `Invalid email or password` | Account not found or wrong password |
| `403` | `Access denied: admin role required` | Account has `user` role (must use User Login) |
| `403` | `Please complete your registration first` | Account is not verified/active |
| `500` | `Failed to login` | Server error |

---

## 4. Frontend Integration Checklist

- **Store State Across Signup Steps:** Keep `email` in component/form state across Steps 1 → 2 → 3 so the user doesn't have to re-enter it.
- **Resend OTP Button:** Call `POST /api/user/auth/signup/send-otp` again with the same `email` and reset your 10-minute countdown timer.
- **Handling `token`:** Save `data.token` and `data.user` after login, and attach `Authorization: Bearer <token>` on authenticated API requests.
- **Consistent Error Parsing:** All error responses follow `{ "success": false, "message": "..." }`, so you can display `response.data.message` directly in toast/form errors.
