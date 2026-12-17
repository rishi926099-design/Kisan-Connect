const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema(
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
            default: null
        },

        reviewer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true
        },

        reviewee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true
        },

        reviewType: {
            type: String,
            enum: [
                "buyer_to_seller",
                "seller_to_buyer"
            ],
            required: true,
            immutable: true
        },

        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
            validate: Number.isInteger
        },

        detailedRatings: {
            productQuality: {
                type: Number,
                min: 1,
                max: 5,
                validate: Number.isInteger
            },

            communication: {
                type: Number,
                min: 1,
                max: 5,
                validate: Number.isInteger
            },

            delivery: {
                type: Number,
                min: 1,
                max: 5,
                validate: Number.isInteger
            },

            paymentExperience: {
                type: Number,
                min: 1,
                max: 5,
                validate: Number.isInteger
            },

            valueForMoney: {
                type: Number,
                min: 1,
                max: 5,
                validate: Number.isInteger
            }
        },

        title: {
            type: String,
            trim: true,
            maxlength: 150
        },

        comment: {
            type: String,
            trim: true,
            maxlength: 2000
        },

        images: {
            type: [{
                type: String,
                trim: true,
                match: /^https:\/\//i
            }],
            validate: {
                validator: function (images) {
                    return images.length <= 5;
                },
                message: "Maximum 5 review images allowed"
            },
            default: []
        },

        isVerifiedPurchase: {
            type: Boolean,
            default: false
        },

        response: {
            message: {
                type: String,
                trim: true,
                maxlength: 1000
            },

            respondedAt: {
                type: Date,
                default: null
            }
        },

        status: {
            type: String,
            enum: [
                "pending",
                "published",
                "hidden",
                "rejected"
            ],
            default: "pending"
        },

        moderationReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        moderatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        moderatedAt: {
            type: Date,
            default: null
        },

        publishedAt: {
            type: Date,
            default: null
        },

        isEdited: {
            type: Boolean,
            default: false
        },

        editedAt: {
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


// Validate review details

reviewSchema.pre("validate", function () {

    if (
        this.reviewer &&
        this.reviewee &&
        this.reviewer.equals(this.reviewee)
    ) {
        this.invalidate(
            "reviewee",
            "Users cannot review themselves"
        );
    }

    if (
        this.status === "published" &&
        !this.isVerifiedPurchase
    ) {
        this.invalidate(
            "isVerifiedPurchase",
            "Order verification is required"
        );
    }

    if (
        this.reviewType === "seller_to_buyer" &&
        this.listing
    ) {
        this.invalidate(
            "listing",
            "Buyer reviews cannot target a product listing"
        );
    }

    if (
        this.status === "rejected" &&
        !this.moderationReason
    ) {
        this.invalidate(
            "moderationReason",
            "Rejection reason is required"
        );
    }
});


// Prevent duplicate reviews

reviewSchema.index(
    {
        order: 1,
        reviewer: 1
    },
    {
        unique: true
    }
);


// Database indexes

reviewSchema.index({
    reviewee: 1,
    status: 1,
    createdAt: -1
});

reviewSchema.index({
    listing: 1,
    status: 1
});

reviewSchema.index({
    reviewer: 1,
    createdAt: -1
});

reviewSchema.index({
    status: 1,
    createdAt: -1
});

reviewSchema.index({
    reviewee: 1,
    rating: -1
});


// Export Review Model

module.exports = mongoose.model(
    "Review",
    reviewSchema
);