const mongoose = require("mongoose");
const crypto = require("crypto");

const AuditLog = require("../../models/audit/auditLog.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Audit Constants
========================================== */

const ACTIONS = [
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

const SEVERITIES = [
    "info",
    "low",
    "medium",
    "high",
    "critical"
];

const STATUSES = [
    "success",
    "failure",
    "warning"
];

const RESOURCES = [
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
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {

        throw new ApiError(
            400,
            "Invalid ID"
        );
    }
};

/* ==========================================
   Verify Active Account
========================================== */

const verifyAccount = async (
    userId,
    session = null
) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!user) {

        throw new ApiError(
            403,
            "Access denied"
        );
    }

    return user;
};

/* ==========================================
   Verify Admin
========================================== */

const verifyAdmin = async (adminId) => {

    const user = await verifyAccount(adminId);

    if (user.role !== "admin") {

        throw new ApiError(
            403,
            "Admin access required"
        );
    }

    return user;
};

/* ==========================================
   Sensitive Data Protection
========================================== */

const isSensitiveField = (field) => {

    return /password|passwd|token|secret|otp|authorization|cookie|apikey|api_key|credential|card|cvv|bank|aadhaar|aadhar|panNumber|email|phone|address|gst|session|signature/i
        .test(String(field));
};

/* ==========================================
   Safe Text
========================================== */

const safeText = (value, maxLength = 500) => {

    if (typeof value !== "string") {
        return undefined;
    }

    return value
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .replace(
            /Bearer\s+\S+/gi,
            "Bearer [REDACTED]"
        )
        .replace(
            /[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
            "[REDACTED]"
        )
        .trim()
        .slice(0, maxLength);
};

/* ==========================================
   Sanitize Changes
========================================== */

const sanitizeChanges = (changes = []) => {

    if (!Array.isArray(changes)) {

        throw new ApiError(
            400,
            "Invalid audit changes"
        );
    }

    return changes
        .slice(0, 50)
        .map(change => {

            const field = safeText(
                change?.field,
                100
            );

            if (!field) {
                return null;
            }

            if (isSensitiveField(field)) {

                return {
                    field,
                    oldValue: "[REDACTED]",
                    newValue: "[REDACTED]"
                };
            }

            // Store only explicitly permitted
            // operational values.

            const allowedFields = [
                "role",
                "status",
                "orderStatus",
                "paymentStatus",
                "verificationStatus",
                "isActive",
                "isBlocked",
                "isEmailVerified",
                "isPhoneVerified",
                "quantity",
                "availableQuantity",
                "pricePerUnit",
                "rating",
                "amount",
                "refundedAmount"
            ];

            if (!allowedFields.includes(field)) {

                return {
                    field,
                    oldValue: "[REDACTED]",
                    newValue: "[REDACTED]"
                };
            }

            const formatValue = value => {

                if (value === null) {
                    return "null";
                }

                if (
                    typeof value === "number" ||
                    typeof value === "boolean"
                ) {

                    return String(value);
                }

                if (
                    typeof value === "string" &&
                    /^[a-zA-Z_]{1,50}$/.test(value)
                ) {

                    return value;
                }

                return "[REDACTED]";
            };

            return {

                field,

                oldValue: formatValue(
                    change.oldValue
                ),

                newValue: formatValue(
                    change.newValue
                )
            };

        })
        .filter(Boolean);
};

/* ==========================================
   Extract Safe Request Metadata
========================================== */

const getRequestMetadata = (req = {}) => {

    const requestPath =
        typeof req.originalUrl === "string"
            ? req.originalUrl.split("?")[0]
            : req.path;

    return {

        requestId: safeText(
            req.requestId,
            100
        ) || crypto.randomUUID(),

        requestMethod: safeText(
            req.method,
            10
        ),

        requestPath: safeText(
            requestPath,
            500
        ),

        ipAddress: safeText(
            req.ip,
            100
        ),

        userAgent: safeText(
            req.headers?.["user-agent"],
            500
        )
    };
};

/* ==========================================
   Create Audit Log
   Internal Service Only
========================================== */

const createAuditLog = async (
    data,
    session = null
) => {

    if (!ACTIONS.includes(data.action)) {

        throw new ApiError(
            400,
            "Invalid audit action"
        );
    }

    if (!RESOURCES.includes(data.resource)) {

        throw new ApiError(
            400,
            "Invalid audit resource"
        );
    }

    const status = data.status || "success";

    const severity = data.severity || "info";

    if (!STATUSES.includes(status)) {

        throw new ApiError(
            400,
            "Invalid audit status"
        );
    }

    if (!SEVERITIES.includes(severity)) {

        throw new ApiError(
            400,
            "Invalid audit severity"
        );
    }

    let user = null;

    let userRole = data.userRole || "system";

    if (data.user) {

        validateId(data.user);

        // Blocked users must also be auditable.

        const account = await User.findById(
            data.user
        ).select("role").session(session);

        if (!account) {

            throw new ApiError(
                404,
                "Audit user not found"
            );
        }

        user = account._id;

        userRole = account.role;

    } else if (
        !["system", "guest"].includes(userRole)
    ) {

        throw new ApiError(
            400,
            "Audit user required"
        );
    }

    if (data.resourceId) {

        validateId(data.resourceId);
    }

    if (
        data.statusCode !== undefined &&
        (
            !Number.isInteger(data.statusCode) ||
            data.statusCode < 100 ||
            data.statusCode > 599
        )
    ) {

        throw new ApiError(
            400,
            "Invalid HTTP status code"
        );
    }

    const [log] = await AuditLog.create(
        [{
            user,

            userRole,

            action: data.action,

            resource: data.resource,

            resourceId:
                data.resourceId || null,

            description:
                safeText(data.description, 500) ||
                `${data.action} ${data.resource}`,

            changes:
                sanitizeChanges(data.changes),

            requestId:
                safeText(data.requestId, 100) ||
                crypto.randomUUID(),

            requestMethod:
                safeText(data.requestMethod, 10),

            requestPath:
                safeText(
                    data.requestPath?.split("?")[0],
                    500
                ),

            ipAddress:
                safeText(data.ipAddress, 100),

            userAgent:
                safeText(data.userAgent, 500),

            status,

            statusCode: data.statusCode,

            severity,

            errorCode:
                safeText(data.errorCode, 100),

            errorMessage:
                status === "failure"
                    ? "Operation failed"
                    : undefined
        }],
        { session }
    );

    return log;
};

/* ==========================================
   Log HTTP Activity
========================================== */

const logActivity = async (
    req,
    data,
    session = null
) => {

    return createAuditLog(
        {
            ...data,

            ...getRequestMetadata(req),

            user: req.user?._id || null,

            userRole:
                req.user?.role || "guest"
        },
        session
    );
};

/* ==========================================
   Log Authentication Event
========================================== */

const logAuthEvent = async (
    userId,
    action,
    options = {}
) => {

    const allowedActions = [
        "register",
        "login",
        "logout",
        "login_failed",
        "password_change",
        "password_reset"
    ];

    if (!allowedActions.includes(action)) {

        throw new ApiError(
            400,
            "Invalid authentication event"
        );
    }

    return createAuditLog({

        user: userId || null,

        userRole: userId ? undefined : "guest",

        action,

        resource: "Auth",

        resourceId: userId || null,

        description: `Authentication event: ${action}`,

        status: action === "login_failed"
            ? "failure"
            : "success",

        severity: action === "login_failed"
            ? "medium"
            : "info",

        requestId: options.requestId,

        ipAddress: options.ipAddress,

        userAgent: options.userAgent
    });
};

/* ==========================================
   Log Security Event
========================================== */

const logSecurityEvent = async (
    data
) => {

    return createAuditLog({

        user: data.user || null,

        userRole:
            data.userRole || "system",

        action: data.action || "system_event",

        resource: data.resource || "System",

        resourceId: data.resourceId,

        description:
            data.description || "Security event detected",

        status: data.status || "warning",

        severity: data.severity || "high",

        requestId: data.requestId,

        ipAddress: data.ipAddress,

        userAgent: data.userAgent,

        errorCode: data.errorCode
    });
};

/* ==========================================
   Log Payment Event
========================================== */

const logPaymentEvent = async (
    userId,
    paymentId,
    data = {},
    session = null
) => {

    validateId(paymentId);

    return createAuditLog(
        {
            user: userId || null,

            userRole: userId
                ? undefined
                : "system",

            action: data.action === "refund"
                ? "refund"
                : "payment",

            resource: "Payment",

            resourceId: paymentId,

            description: "Payment activity recorded",

            changes: data.changes || [],

            status: data.status || "success",

            severity: data.status === "failure"
                ? "high"
                : "info",

            requestId: data.requestId
        },
        session
    );
};

/* ==========================================
   Build Audit Filters
========================================== */

const buildFilters = (query = {}) => {

    const filter = {};

    if (query.action !== undefined) {

        if (!ACTIONS.includes(query.action)) {

            throw new ApiError(
                400,
                "Invalid audit action"
            );
        }

        filter.action = query.action;
    }

    if (query.resource !== undefined) {

        if (!RESOURCES.includes(query.resource)) {

            throw new ApiError(
                400,
                "Invalid audit resource"
            );
        }

        filter.resource = query.resource;
    }

    if (query.status !== undefined) {

        if (!STATUSES.includes(query.status)) {

            throw new ApiError(
                400,
                "Invalid audit status"
            );
        }

        filter.status = query.status;
    }

    if (query.severity !== undefined) {

        if (!SEVERITIES.includes(query.severity)) {

            throw new ApiError(
                400,
                "Invalid audit severity"
            );
        }

        filter.severity = query.severity;
    }

    if (query.userId !== undefined) {

        validateId(query.userId);

        filter.user = new mongoose.Types.ObjectId(
            String(query.userId)
        );
    }

    if (query.resourceId !== undefined) {

        validateId(query.resourceId);

        filter.resourceId =
            new mongoose.Types.ObjectId(
                String(query.resourceId)
            );
    }

    if (query.requestId !== undefined) {

        if (
            typeof query.requestId !== "string" ||
            query.requestId.length > 100
        ) {

            throw new ApiError(
                400,
                "Invalid request ID"
            );
        }

        filter.requestId = query.requestId;
    }

    if (query.fromDate || query.toDate) {

        filter.createdAt = {};

        if (query.fromDate) {

            const from = new Date(query.fromDate);

            if (Number.isNaN(from.getTime())) {

                throw new ApiError(
                    400,
                    "Invalid from date"
                );
            }

            filter.createdAt.$gte = from;
        }

        if (query.toDate) {

            const to = new Date(query.toDate);

            if (Number.isNaN(to.getTime())) {

                throw new ApiError(
                    400,
                    "Invalid to date"
                );
            }

            filter.createdAt.$lte = to;
        }

        if (
            filter.createdAt.$gte &&
            filter.createdAt.$lte &&
            filter.createdAt.$gte >
                filter.createdAt.$lte
        ) {

            throw new ApiError(
                400,
                "Invalid date range"
            );
        }
    }

    return filter;
};

/* ==========================================
   Paginate Audit Logs
========================================== */

const paginateLogs = async (
    filter,
    query = {},
    projection = null
) => {

    const { page, limit, skip } =
        getPagination(query);

    const logsQuery = AuditLog.find(filter)
        .sort({
            createdAt: -1,
            _id: -1
        })
        .skip(skip)
        .limit(limit);

    if (projection) {

        logsQuery.select(projection);
    }

    const [logs, total] = await Promise.all([

        logsQuery.lean(),

        AuditLog.countDocuments(filter)
    ]);

    return {

        logs,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get All Audit Logs - Admin Only
========================================== */

const getAllAuditLogs = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    return paginateLogs(
        buildFilters(query),
        query
    );
};

/* ==========================================
   Get Audit Log By ID - Admin Only
========================================== */

const getAuditLogById = async (
    adminId,
    logId
) => {

    await verifyAdmin(adminId);

    validateId(logId);

    const log = await AuditLog.findById(
        logId
    ).populate(
        "user",
        "fullName role"
    );

    if (!log) {

        throw new ApiError(
            404,
            "Audit log not found"
        );
    }

    return log;
};

/* ==========================================
   Get My Account Activity
========================================== */

const getMyActivity = async (
    userId,
    query = {}
) => {

    await verifyAccount(userId);

    const filter = {

        ...buildFilters(query),

        user: userId,

        resource: "Auth",

        action: {
            $in: [
                "register",
                "login",
                "logout",
                "login_failed",
                "password_change",
                "password_reset"
            ]
        }
    };

    return paginateLogs(
        filter,
        query,
        "action resource status severity createdAt"
    );
};

/* ==========================================
   Get User Activity - Admin Only
========================================== */

const getUserActivity = async (
    adminId,
    userId,
    query = {}
) => {

    await verifyAdmin(adminId);

    validateId(userId);

    return paginateLogs(
        {
            ...buildFilters(query),

            user: userId
        },
        query
    );
};

/* ==========================================
   Get Resource History - Admin Only
========================================== */

const getResourceHistory = async (
    adminId,
    resource,
    resourceId,
    query = {}
) => {

    await verifyAdmin(adminId);

    validateId(resourceId);

    if (!RESOURCES.includes(resource)) {

        throw new ApiError(
            400,
            "Invalid resource"
        );
    }

    return paginateLogs(
        {
            ...buildFilters(query),

            resource,

            resourceId
        },
        query
    );
};

/* ==========================================
   Get Security Alerts - Admin Only
========================================== */

const getSecurityAlerts = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    return paginateLogs(
        {
            ...buildFilters(query),

            severity: {
                $in: ["high", "critical"]
            }
        },
        query
    );
};

/* ==========================================
   Get Failed Login Attempts
========================================== */

const getFailedLoginAttempts = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    return paginateLogs(
        {
            ...buildFilters(query),

            action: "login_failed",

            status: "failure"
        },
        query
    );
};

/* ==========================================
   Get Audit Statistics
========================================== */

const getAuditStats = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    const filter = buildFilters(query);

    // Default reporting period: last 30 days.

    if (!filter.createdAt) {

        filter.createdAt = {
            $gte: new Date(
                Date.now() - 30 * 24 * 60 * 60 * 1000
            )
        };
    }

    const [stats] = await AuditLog.aggregate([

        {
            $match: filter
        },

        {
            $facet: {

                total: [
                    { $count: "count" }
                ],

                byAction: [
                    {
                        $group: {
                            _id: "$action",
                            count: { $sum: 1 }
                        }
                    },
                    { $sort: { count: -1 } }
                ],

                bySeverity: [
                    {
                        $group: {
                            _id: "$severity",
                            count: { $sum: 1 }
                        }
                    }
                ],

                byStatus: [
                    {
                        $group: {
                            _id: "$status",
                            count: { $sum: 1 }
                        }
                    }
                ],

                byResource: [
                    {
                        $group: {
                            _id: "$resource",
                            count: { $sum: 1 }
                        }
                    }
                ],

                failedLogins: [
                    {
                        $match: {
                            action: "login_failed"
                        }
                    },
                    { $count: "count" }
                ],

                securityAlerts: [
                    {
                        $match: {
                            severity: {
                                $in: [
                                    "high",
                                    "critical"
                                ]
                            }
                        }
                    },
                    { $count: "count" }
                ]
            }
        }
    ]);

    const toObject = items =>
        Object.fromEntries(
            (items || []).map(item => [
                item._id,
                item.count
            ])
        );

    return {

        totalLogs:
            stats?.total?.[0]?.count || 0,

        failedLogins:
            stats?.failedLogins?.[0]?.count || 0,

        securityAlerts:
            stats?.securityAlerts?.[0]?.count || 0,

        byAction:
            toObject(stats?.byAction),

        bySeverity:
            toObject(stats?.bySeverity),

        byStatus:
            toObject(stats?.byStatus),

        byResource:
            toObject(stats?.byResource)
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    createAuditLog,

    logActivity,

    logAuthEvent,

    logSecurityEvent,

    logPaymentEvent,

    getAllAuditLogs,

    getAuditLogById,

    getMyActivity,

    getUserActivity,

    getResourceHistory,

    getSecurityAlerts,

    getFailedLoginAttempts,

    getAuditStats
};
