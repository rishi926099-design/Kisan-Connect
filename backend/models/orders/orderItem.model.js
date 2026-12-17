const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
    {
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            immutable: true
        },

        listing: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Listing",
            required: true,
            immutable: true
        },

        category: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category",
            required: true
        },

        productSnapshot: {
            title: {
                type: String,
                required: true,
                trim: true,
                maxlength: 150
            },

            cropName: {
                type: String,
                required: true,
                trim: true
            },

            variety: {
                type: String,
                trim: true
            },

            imageUrl: {
                type: String,
                trim: true
            },

            qualityGrade: {
                type: String,
                enum: ["A", "B", "C", "ungraded"],
                default: "ungraded"
            },

            farmingType: {
                type: String,
                enum: [
                    "organic",
                    "conventional",
                    "mixed"
                ],
                default: "conventional"
            },

            isOrganicCertified: {
                type: Boolean,
                default: false
            },

            harvestDate: {
                type: Date
            }
        },

        quantity: {
            type: Number,
            required: true,
            min: 0.001,
            validate: {
                validator: function (value) {
                    const scaled = value * 1000;

                    return Number.isSafeInteger(
                        Math.round(scaled)
                    ) &&
                    Math.abs(
                        scaled - Math.round(scaled)
                    ) < 0.000001;
                },
                message: "Quantity supports up to 3 decimal places"
            }
        },

        unit: {
            type: String,
            enum: ["kg", "quintal", "tonne"],
            required: true
        },

        originalPricePerUnit: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isSafeInteger
        },

        pricePerUnit: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isSafeInteger
        },

        subtotal: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isSafeInteger
        },

        discountAmount: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        totalAmount: {
            type: Number,
            required: true,
            min: 0,
            validate: Number.isSafeInteger
        },

        currency: {
            type: String,
            enum: ["INR"],
            default: "INR"
        },

        notes: {
            type: String,
            trim: true,
            maxlength: 500
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Calculate item amounts

orderItemSchema.pre("validate", function () {

    // All monetary amounts are stored in paise

    if (
        !Number.isFinite(this.quantity) ||
        !Number.isSafeInteger(this.pricePerUnit)
    ) {
        return;
    }

    this.subtotal = Math.round(
        this.quantity * this.pricePerUnit
    );

    if (this.discountAmount > this.subtotal) {
        this.invalidate(
            "discountAmount",
            "Discount cannot exceed item subtotal"
        );
    }

    this.totalAmount =
        this.subtotal - this.discountAmount;
});


// Database indexes

orderItemSchema.index({ order: 1, listing: 1 }, {
    unique: true
});

orderItemSchema.index({ listing: 1 });

orderItemSchema.index({ category: 1 });


// Export Order Item Model

module.exports = mongoose.model(
    "OrderItem",
    orderItemSchema
);