const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        userRole: {
            type: String,
            enum: [
                "farmer",
                "buyer",
                "fpo",
                "admin",
                "system",
                "guest"
            ],
            required: true
        },

        action: {
            type: String,
            enum: [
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
            ],
            required: true
        },

        resource: {
            type: String,
            enum: [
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
            ],
            required: true
        },

        resourceId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },

        description: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000
        },

        changes: [{
            field: {
                type: String,
                required: true,
                trim: true,
                maxlength: 100
            },

            oldValue: {
                type: String,
                maxlength: 500
            },

            newValue: {
                type: String,
                maxlength: 500
            }
        }],

        requestId: {
            type: String,
            trim: true,
            maxlength: 100
        },

        requestMethod: {
            type: String,
            enum: [
                "GET",
                "POST",
                "PUT",
                "PATCH",
                "DELETE",
                "OPTIONS",
                "HEAD"
            ]
        },

        requestPath: {
            type: String,
            trim: true,
            maxlength: 500
        },

        ipAddress: {
            type: String,
            trim: true,
            maxlength: 45
        },

        userAgent: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        status: {
            type: String,
            enum: [
                "success",
                "failure",
                "warning"
            ],
            required: true
        },

        statusCode: {
            type: Number,
            min: 100,
            max: 599,
            validate: Number.isInteger
        },

        severity: {
            type: String,
            enum: [
                "info",
                "low",
                "medium",
                "high",
                "critical"
            ],
            default: "info"
        },

        errorCode: {
            type: String,
            trim: true,
            maxlength: 100
        },

        errorMessage: {
            type: String,
            trim: true,
            maxlength: 1000
        }
    },
    {
        timestamps: {
            createdAt: true,
            updatedAt: false
        },
        versionKey: false
    }
);


// Validate audit log details

auditLogSchema.pre("validate", function () {

    if (
        !["system", "guest"].includes(this.userRole) &&
        !this.user
    ) {
        this.invalidate(
            "user",
            "User reference is required"
        );
    }

    const sensitiveFields =
        /password|token|secret|authorization|cookie|otp|cvv|pin|apikey|api_key|credential|cardnumber/i;

    for (const change of this.changes) {

        if (sensitiveFields.test(change.field)) {
            change.oldValue = "[REDACTED]";
            change.newValue = "[REDACTED]";
        }
    }
});


// Prevent modification through document save

auditLogSchema.pre("save", function () {

    if (!this.isNew) {
        throw new Error(
            "Existing audit logs cannot be modified"
        );
    }
});


// Prevent modification through query operations

auditLogSchema.pre(
    [
        "updateOne",
        "updateMany",
        "findOneAndUpdate",
        "replaceOne",
        "findOneAndReplace",
        "deleteMany",
        "findOneAndDelete"
    ],
    function () {
        throw new Error(
            "Audit logs are append-only records"
        );
    }
);


// Prevent deleteOne operations

auditLogSchema.pre(
    "deleteOne",
    {
        document: true,
        query: true
    },
    function () {
        throw new Error(
            "Audit logs cannot be deleted"
        );
    }
);


// Database indexes

auditLogSchema.index({
    user: 1,
    createdAt: -1
});

auditLogSchema.index({
    resource: 1,
    resourceId: 1,
    createdAt: -1
});

auditLogSchema.index({
    action: 1,
    createdAt: -1
});

auditLogSchema.index({
    status: 1,
    createdAt: -1
});

auditLogSchema.index({
    severity: 1,
    createdAt: -1
});

auditLogSchema.index({
    requestId: 1
});

auditLogSchema.index({
    createdAt: -1
});


// Export Audit Log Model

module.exports = mongoose.model(
    "AuditLog",
    auditLogSchema
);