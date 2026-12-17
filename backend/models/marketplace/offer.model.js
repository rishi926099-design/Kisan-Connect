const mongoose = require("mongoose");

const offerSchema = new mongoose.Schema(
    {
        offerId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        listing: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Listing",
            required: true
        },

        buyer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        seller: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        quantity: {
            type: Number,
            required: true,
            min: 0.001
        },

        unit: {
            type: String,
            enum: ["kg", "quintal", "tonne"],
            required: true
        },

        originalPricePerUnit: {
            type: Number,
            required: true,
            min: 0.01
        },

        offeredPricePerUnit: {
            type: Number,
            required: true,
            min: 0.01
        },

        counterPricePerUnit: {
            type: Number,
            min: 0.01
        },

        finalPricePerUnit: {
            type: Number,
            min: 0.01
        },

        currency: {
            type: String,
            enum: ["INR"],
            default: "INR"
        },

        message: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        sellerResponse: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        status: {
            type: String,
            enum: [
                "pending",
                "countered",
                "accepted",
                "rejected",
                "cancelled",
                "expired",
                "converted"
            ],
            default: "pending"
        },

        expiresAt: {
            type: Date,
            required: true,
            default: () => new Date(
                Date.now() + 48 * 60 * 60 * 1000
            )
        },

        respondedAt: {
            type: Date,
            default: null
        },

        acceptedAt: {
            type: Date,
            default: null
        },

        rejectionReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Validate offer details

offerSchema.pre("validate", function () {

    if (
        this.buyer &&
        this.seller &&
        this.buyer.equals(this.seller)
    ) {
        this.invalidate(
            "buyer",
            "Buyer and seller cannot be the same user"
        );
    }

    if (
        this.isNew &&
        this.expiresAt &&
        this.expiresAt <= new Date()
    ) {
        this.invalidate(
            "expiresAt",
            "Offer expiry must be in the future"
        );
    }

    if (
        this.status === "countered" &&
        this.counterPricePerUnit == null
    ) {
        this.invalidate(
            "counterPricePerUnit",
            "Counter price is required"
        );
    }

    if (
        ["accepted", "converted"].includes(this.status) &&
        this.finalPricePerUnit == null
    ) {
        this.invalidate(
            "finalPricePerUnit",
            "Final price is required"
        );
    }

    if (this.status === "converted" && !this.order) {
        this.invalidate(
            "order",
            "Order reference is required"
        );
    }
});


// Calculate offered amount

offerSchema.virtual("totalOfferedAmount").get(function () {
    return Number(
        (this.quantity * this.offeredPricePerUnit).toFixed(2)
    );
});


// Calculate final agreed amount

offerSchema.virtual("finalAmount").get(function () {

    if (this.finalPricePerUnit == null) {
        return null;
    }

    return Number(
        (this.quantity * this.finalPricePerUnit).toFixed(2)
    );
});


offerSchema.set("toJSON", { virtuals: true });
offerSchema.set("toObject", { virtuals: true });


// Database indexes

offerSchema.index({ listing: 1, status: 1 });

offerSchema.index({
    buyer: 1,
    status: 1,
    createdAt: -1
});

offerSchema.index({
    seller: 1,
    status: 1,
    createdAt: -1
});

offerSchema.index({ status: 1, expiresAt: 1 });


// Export Offer Model

module.exports = mongoose.model(
    "Offer",
    offerSchema
);