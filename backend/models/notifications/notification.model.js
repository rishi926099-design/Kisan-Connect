const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
    {
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 150
        },

        message: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000
        },

        type: {
            type: String,
            enum: [
                "account",
                "verification",
                "marketplace",
                "listing",
                "offer",
                "order",
                "payment",
                "refund",
                "delivery",
                "review",
                "security",
                "system",
                "announcement"
            ],
            required: true
        },

        priority: {
            type: String,
            enum: [
                "low",
                "normal",
                "high",
                "urgent"
            ],
            default: "normal"
        },

        referenceModel: {
            type: String,
            enum: [
                "User",
                "Farmer",
                "Buyer",
                "FPO",
                "Category",
                "Listing",
                "Offer",
                "Order",
                "Payment",
                "Delivery",
                "Review"
            ]
        },

        referenceId: {
            type: mongoose.Schema.Types.ObjectId,
            refPath: "referenceModel"
        },

        actionUrl: {
            type: String,
            trim: true,
            maxlength: 500,
            validate: {
                validator: function (value) {
                    return /^\/(?!\/)[a-zA-Z0-9/_?=&%.-]*$/
                        .test(value);
                },
                message: "Only internal action URLs are allowed"
            }
        },

        channels: {
            type: [{
                type: String,
                enum: [
                    "in_app",
                    "email",
                    "sms",
                    "push"
                ]
            }],
            default: ["in_app"],
            validate: {
                validator: function (channels) {
                    return channels.length > 0 &&
                        new Set(channels).size === channels.length;
                },
                message: "Channels must be non-empty and unique"
            }
        },

        deliveryStatus: {
            email: {
                type: String,
                enum: [
                    "not_requested",
                    "pending",
                    "sent",
                    "failed"
                ],
                default: "not_requested"
            },

            sms: {
                type: String,
                enum: [
                    "not_requested",
                    "pending",
                    "sent",
                    "failed"
                ],
                default: "not_requested"
            },

            push: {
                type: String,
                enum: [
                    "not_requested",
                    "pending",
                    "sent",
                    "failed"
                ],
                default: "not_requested"
            }
        },

        isRead: {
            type: Boolean,
            default: false
        },

        readAt: {
            type: Date,
            default: null
        },

        isArchived: {
            type: Boolean,
            default: false
        },

        archivedAt: {
            type: Date,
            default: null
        },

        expiresAt: {
            type: Date,
            default: null
        },

        deletedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Validate notification details

notificationSchema.pre("validate", function () {

    if (
        Boolean(this.referenceId) !==
        Boolean(this.referenceModel)
    ) {
        this.invalidate(
            "referenceId",
            "Reference ID and model must be provided together"
        );
    }

    if (this.isRead && !this.readAt) {
        this.readAt = new Date();
    }

    if (!this.isRead) {
        this.readAt = null;
    }

    if (this.isArchived && !this.archivedAt) {
        this.archivedAt = new Date();
    }

    if (!this.isArchived) {
        this.archivedAt = null;
    }

    if (
        this.isNew &&
        this.expiresAt &&
        this.expiresAt <= new Date()
    ) {
        this.invalidate(
            "expiresAt",
            "Expiry date must be in the future"
        );
    }

    if (this.isNew) {
        for (const channel of ["email", "sms", "push"]) {
            this.deliveryStatus[channel] =
                this.channels.includes(channel)
                    ? "pending"
                    : "not_requested";
        }
    }
});


// Mark notification as read

notificationSchema.methods.markAsRead = function () {

    this.isRead = true;

    if (!this.readAt) {
        this.readAt = new Date();
    }

    return this.save();
};


// Archive notification

notificationSchema.methods.archive = function () {

    this.isArchived = true;

    if (!this.archivedAt) {
        this.archivedAt = new Date();
    }

    return this.save();
};


// Database indexes

notificationSchema.index({
    recipient: 1,
    isArchived: 1,
    deletedAt: 1,
    createdAt: -1
});

notificationSchema.index({
    recipient: 1,
    isRead: 1,
    isArchived: 1,
    deletedAt: 1,
    createdAt: -1
});

notificationSchema.index({
    recipient: 1,
    type: 1,
    createdAt: -1
});

notificationSchema.index({
    referenceModel: 1,
    referenceId: 1
});

notificationSchema.index({
    expiresAt: 1
});


// Export Notification Model

module.exports = mongoose.model(
    "Notification",
    notificationSchema
);