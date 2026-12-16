const mongoose = require("mongoose");

const buyerSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        buyerId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        buyerType: {
            type: String,
            enum: [
                "individual",
                "retailer",
                "wholesaler",
                "restaurant",
                "processor",
                "exporter"
            ],
            required: true
        },

        businessName: {
            type: String,
            trim: true,
            maxlength: 150
        },

        gstNumber: {
            type: String,
            trim: true,
            uppercase: true,
            match: [
                /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
                "Invalid GST number format"
            ]
        },

        address: {
            street: {
                type: String,
                trim: true
            },

            city: {
                type: String,
                required: true,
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

        preferredCategories: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category"
        }],

        preferredLanguage: {
            type: String,
            default: "Hindi",
            trim: true
        },

        verificationStatus: {
            type: String,
            enum: [
                "pending",
                "verified",
                "rejected"
            ],
            default: "pending"
        },

        verifiedAt: {
            type: Date,
            default: null
        },

        trustScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 0
        },

        averageRating: {
            type: Number,
            min: 0,
            max: 5,
            default: 0
        },

        totalReviews: {
            type: Number,
            min: 0,
            default: 0
        },

        totalOrders: {
            type: Number,
            min: 0,
            default: 0
        },

        completedOrders: {
            type: Number,
            min: 0,
            default: 0
        },

        cancelledOrders: {
            type: Number,
            min: 0,
            default: 0
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Database indexes

buyerSchema.index({ buyerType: 1 });

buyerSchema.index({
    "address.state": 1,
    "address.district": 1
});

buyerSchema.index({ verificationStatus: 1 });

buyerSchema.index({ trustScore: -1 });


// Export Buyer Model

module.exports = mongoose.model(
    "Buyer",
    buyerSchema
);