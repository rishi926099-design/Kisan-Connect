const mongoose = require("mongoose");

const listingSchema = new mongoose.Schema(
    {
        listingId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        seller: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        sellerType: {
            type: String,
            enum: ["farmer", "fpo"],
            required: true
        },

        category: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category",
            required: true
        },

        title: {
            type: String,
            required: true,
            trim: true,
            minlength: 3,
            maxlength: 150
        },

        description: {
            type: String,
            required: true,
            trim: true,
            maxlength: 3000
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

        quantity: {
            type: Number,
            required: true,
            min: 0.001
        },

        availableQuantity: {
            type: Number,
            required: true,
            min: 0
        },

        minimumOrderQuantity: {
            type: Number,
            default: 1,
            min: 0.001
        },

        unit: {
            type: String,
            enum: ["kg", "quintal", "tonne"],
            required: true
        },

        pricePerUnit: {
            type: Number,
            required: true,
            min: 0.01
        },

        currency: {
            type: String,
            enum: ["INR"],
            default: "INR"
        },

        isNegotiable: {
            type: Boolean,
            default: true
        },

        qualityGrade: {
            type: String,
            enum: ["A", "B", "C", "ungraded"],
            default: "ungraded"
        },

        farmingType: {
            type: String,
            enum: ["organic", "conventional", "mixed"],
            default: "conventional"
        },

        isOrganicCertified: {
            type: Boolean,
            default: false
        },

        harvestDate: {
            type: Date
        },

        expiryDate: {
            type: Date
        },

        location: {
            village: {
                type: String,
                trim: true
            },

            district: {
                type: String,
                required: true,
                trim: true
            },

            state: {
                type: String,
                required: true,
                trim: true
            },

            pincode: {
                type: String,
                match: /^[1-9]\d{5}$/
            }
        },

        deliveryOptions: [{
            type: String,
            enum: [
                "self_pickup",
                "seller_delivery",
                "third_party_delivery"
            ]
        }],

        tags: [{
            type: String,
            trim: true,
            lowercase: true
        }],

        aiGenerated: {
            type: Boolean,
            default: false
        },

        status: {
            type: String,
            enum: [
                "draft",
                "pending",
                "active",
                "sold_out",
                "expired",
                "rejected",
                "inactive"
            ],
            default: "draft"
        },

        isFeatured: {
            type: Boolean,
            default: false
        },

        views: {
            type: Number,
            min: 0,
            default: 0
        },

        publishedAt: {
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


// Initialize available quantity

listingSchema.pre("validate", function () {

    if (this.isNew && this.availableQuantity == null) {
        this.availableQuantity = this.quantity;
    }

    if (this.availableQuantity > this.quantity) {
        this.invalidate(
            "availableQuantity",
            "Available quantity cannot exceed total quantity"
        );
    }

    if (this.minimumOrderQuantity > this.quantity) {
        this.invalidate(
            "minimumOrderQuantity",
            "Minimum order quantity cannot exceed total quantity"
        );
    }

    if (
        this.harvestDate &&
        this.expiryDate &&
        this.expiryDate < this.harvestDate
    ) {
        this.invalidate(
            "expiryDate",
            "Expiry date cannot be before harvest date"
        );
    }
});


// Calculate total available stock value

listingSchema.virtual("totalStockValue").get(function () {
    return Number(
        (this.availableQuantity * this.pricePerUnit).toFixed(2)
    );
});


listingSchema.set("toJSON", { virtuals: true });
listingSchema.set("toObject", { virtuals: true });


// Database indexes

listingSchema.index({ seller: 1, status: 1 });

listingSchema.index({ category: 1, status: 1 });

listingSchema.index({
    "location.state": 1,
    "location.district": 1,
    status: 1
});

listingSchema.index({ status: 1, pricePerUnit: 1 });

listingSchema.index({ status: 1, createdAt: -1 });

listingSchema.index({ status: 1, expiryDate: 1 });

listingSchema.index({
    title: "text",
    cropName: "text",
    description: "text",
    tags: "text"
});


// Export Listing Model

module.exports = mongoose.model(
    "Listing",
    listingSchema
);