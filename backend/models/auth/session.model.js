const mongoose = require("mongoose");

const { Schema, model } = mongoose;

/* ==========================================
   Session Schema
========================================== */

const sessionSchema = new Schema(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true
        },

        sessionId: {
            type: String,
            required: true,
            unique: true,
            immutable: true
        },

        refreshTokenHash: {
            type: String,
            required: true,
            select: false,
            match: /^[a-f0-9]{64}$/
        },

        tokenVersion: {
            type: Number,
            default: 0,
            min: 0,
            validate: Number.isSafeInteger
        },

        deviceName: {
            type: String,
            trim: true,
            maxlength: 150,
            default: null
        },

        userAgent: {
            type: String,
            maxlength: 500,
            default: null
        },

        ipAddress: {
            type: String,
            maxlength: 100,
            default: null
        },

        lastUsedAt: {
            type: Date,
            default: Date.now
        },

        expiresAt: {
            type: Date,
            required: true
        },

        isRevoked: {
            type: Boolean,
            default: false
        },

        revokedAt: {
            type: Date,
            default: null
        },

        revokeReason: {
            type: String,
            enum: [
                "logout",
                "logout_all",
                "password_change",
                "password_reset",
                "token_reuse",
                "account_blocked",
                "admin_revoked"
            ],
            default: null
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

/* ==========================================
   Schema Validation
========================================== */

sessionSchema.pre("validate", function () {

    if (this.isRevoked && !this.revokedAt) {
        this.revokedAt = new Date();
    }

    if (this.isRevoked && !this.revokeReason) {
        this.invalidate(
            "revokeReason",
            "Revocation reason is required"
        );
    }

    if (!this.isRevoked) {
        this.revokedAt = null;
        this.revokeReason = null;
    }

    if (
        this.isNew &&
        this.expiresAt &&
        this.expiresAt.getTime() <= Date.now()
    ) {
        this.invalidate(
            "expiresAt",
            "Session expiration must be in the future"
        );
    }
});

/* ==========================================
   Remove Sensitive Data
========================================== */

const sanitizeSession = function (doc, ret) {

    delete ret.refreshTokenHash;
    delete ret.tokenVersion;

    return ret;
};

sessionSchema.set("toJSON", {
    transform: sanitizeSession
});

sessionSchema.set("toObject", {
    transform: sanitizeSession
});

/* ==========================================
   Indexes
========================================== */

sessionSchema.index({
    user: 1,
    isRevoked: 1,
    expiresAt: 1
});

sessionSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 }
);

sessionSchema.index({
    user: 1,
    lastUsedAt: -1
});

/* ==========================================
   Export Model
========================================== */

module.exports = model("Session", sessionSchema);