const { body, query, param } = require("express-validator");

const {
    validateObjectId,
    paginationValidator,
    searchValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
========================================== */

const USER_ROLES = [
    "farmer",
    "buyer",
    "fpo",
    "admin"
];

const PROFILE_TYPES = [
    "farmer",
    "buyer",
    "fpo"
];

const VERIFICATION_STATUSES = [
    "pending",
    "verified",
    "rejected"
];

const AUDIT_ACTIONS = [
    "register",
    "login",
    "logout",
    "login_failed",
    "password_change",
    "password_reset",
    "create",
    "read",
    "update",
    "delete",
    "verify",
    "approve",
    "reject",
    "block",
    "unblock",
    "publish",
    "accept",
    "cancel",
    "payment",
    "refund",
    "status_change",
    "access_denied",
    "system_event"
];

const AUDIT_RESOURCES = [
    "User",
    "Farmer",
    "Buyer",
    "FPO",
    "Category",
    "Listing",
    "ListingImage",
    "Offer",
    "Order",
    "OrderItem",
    "Payment",
    "Delivery",
    "Review",
    "Notification",
    "AuditLog",
    "Auth",
    "System"
];

/* ==========================================
   Reusable Boolean Query Validator
========================================== */

const booleanQuery = (field) => {

    return query(field)
        .optional()
        .isString()
        .bail()
        .isIn(["true", "false"])
        .withMessage(`${field} must be true or false`)
        .bail()
        .toBoolean(true);
};

/* ==========================================
   Reusable Date Range Validation
========================================== */

const dateRangeValidator = () => [

    query("startDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid start date")
        .bail()
        .toDate(),

    query("endDate")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid end date")
        .bail()
        .toDate()
        .custom((value, { req }) => {

            if (
                req.query.startDate &&
                new Date(value) <
                    new Date(req.query.startDate)
            ) {
                throw new Error(
                    "End date cannot be before start date"
                );
            }

            return true;
        })
];

/* ==========================================
   Get All Users
========================================== */

const getAllUsersValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "fullName",
        "lastLogin"
    ]),

    query("role")
        .optional()
        .isString()
        .bail()
        .isIn(USER_ROLES)
        .withMessage("Invalid user role"),

    booleanQuery("isActive"),

    booleanQuery("isBlocked"),

    booleanQuery("isEmailVerified"),

    booleanQuery("isPhoneVerified"),

    ...dateRangeValidator()
];

/* ==========================================
   Get User By ID
========================================== */

const getUserByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Block User
========================================== */

const blockUserValidator = [

    validateObjectId("id"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage(
            "Blocking reason must contain 5 to 500 characters"
        )
];

/* ==========================================
   Unblock User
========================================== */

const unblockUserValidator = [

    validateObjectId("id"),

    body("reason")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage("Invalid unblocking reason")
];

/* ==========================================
   Update User Account Status
========================================== */

const updateUserStatusValidator = [

    validateObjectId("id"),

    body("isActive")
        .custom(value => typeof value === "boolean")
        .withMessage("isActive must be true or false"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 500 })
        .withMessage("Invalid status update reason")
];

/* ==========================================
   Delete User - Soft Delete
========================================== */

const deleteUserValidator = [

    validateObjectId("id"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage("Deletion reason is required")
];

/* ==========================================
   Get Profile Verification Requests
========================================== */

const getVerificationRequestsValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt"
    ]),

    query("profileType")
        .optional()
        .isString()
        .bail()
        .isIn(PROFILE_TYPES)
        .withMessage("Invalid profile type"),

    query("verificationStatus")
        .optional()
        .isString()
        .bail()
        .isIn(VERIFICATION_STATUSES)
        .withMessage("Invalid verification status")
];

/* ==========================================
   Verify Profile
========================================== */

const verifyProfileValidator = [

    param("profileType")
        .isString()
        .bail()
        .isIn(PROFILE_TYPES)
        .withMessage("Invalid profile type"),

    validateObjectId("id"),

    body("verificationStatus")
        .isString()
        .bail()
        .isIn(["verified", "rejected"])
        .withMessage("Invalid verification decision"),

    body("reason")
        .if((value, { req }) =>
            req.body.verificationStatus === "rejected"
        )
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage("Rejection reason is required")
];

/* ==========================================
   Get Pending Listings
========================================== */

const getPendingListingsValidator = [

    ...paginationValidator,

    ...searchValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt",
        "pricePerUnit"
    ]),

    query("sellerType")
        .optional()
        .isString()
        .bail()
        .isIn(["farmer", "fpo"])
        .withMessage("Invalid seller type"),

    query("category")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid category ID")
];

/* ==========================================
   Approve Listing
========================================== */

const approveListingValidator = [

    validateObjectId("id")
];

/* ==========================================
   Reject Listing
========================================== */

const rejectListingValidator = [

    validateObjectId("id"),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage("Listing rejection reason is required")
];

/* ==========================================
   Update Featured Listing
========================================== */

const updateFeaturedListingValidator = [

    validateObjectId("id"),

    body("isFeatured")
        .custom(value => typeof value === "boolean")
        .withMessage("isFeatured must be true or false")
];

/* ==========================================
   Verify Organic Certification
========================================== */

const verifyOrganicCertificationValidator = [

    validateObjectId("id"),

    body("isOrganicCertified")
        .custom(value => typeof value === "boolean")
        .withMessage(
            "isOrganicCertified must be true or false"
        ),

    body("reason")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 500 })
        .withMessage("Certification decision reason is required")
];

/* ==========================================
   Get Audit Logs
========================================== */

const getAuditLogsValidator = [

    ...paginationValidator,

    ...sortValidator(["createdAt"]),

    query("user")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid user ID"),

    query("userRole")
        .optional()
        .isString()
        .bail()
        .isIn([
            ...USER_ROLES,
            "system",
            "guest"
        ])
        .withMessage("Invalid user role"),

    query("action")
        .optional()
        .isString()
        .bail()
        .isIn(AUDIT_ACTIONS)
        .withMessage("Invalid audit action"),

    query("resource")
        .optional()
        .isString()
        .bail()
        .isIn(AUDIT_RESOURCES)
        .withMessage("Invalid audit resource"),

    query("resourceId")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid resource ID"),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn([
            "success",
            "failure",
            "warning"
        ])
        .withMessage("Invalid audit status"),

    query("severity")
        .optional()
        .isString()
        .bail()
        .isIn([
            "info",
            "low",
            "medium",
            "high",
            "critical"
        ])
        .withMessage("Invalid severity"),

    query("requestId")
        .optional()
        .isString()
        .bail()
        .isUUID()
        .withMessage("Invalid request ID"),

    ...dateRangeValidator()
];

/* ==========================================
   Get Audit Log By ID
========================================== */

const getAuditLogByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Admin Dashboard
========================================== */

const getAdminDashboardValidator = [

    query("period")
        .optional()
        .isString()
        .bail()
        .isIn([
            "today",
            "week",
            "month",
            "year",
            "all"
        ])
        .withMessage("Invalid dashboard period")
];

/* ==========================================
   Admin Analytics
========================================== */

const getAnalyticsValidator = [

    ...dateRangeValidator(),

    query("groupBy")
        .optional()
        .isString()
        .bail()
        .isIn([
            "day",
            "week",
            "month",
            "year"
        ])
        .withMessage("Invalid analytics grouping")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    getAllUsersValidator,
    getUserByIdValidator,
    blockUserValidator,
    unblockUserValidator,
    updateUserStatusValidator,
    deleteUserValidator,
    getVerificationRequestsValidator,
    verifyProfileValidator,
    getPendingListingsValidator,
    approveListingValidator,
    rejectListingValidator,
    updateFeaturedListingValidator,
    verifyOrganicCertificationValidator,
    getAuditLogsValidator,
    getAuditLogByIdValidator,
    getAdminDashboardValidator,
    getAnalyticsValidator
};