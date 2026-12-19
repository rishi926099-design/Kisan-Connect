const mongoose = require("mongoose");

const Review = require("../../models/reviews/review.model");
const Order = require("../../models/orders/order.model");
const OrderItem = require("../../models/orders/orderItem.model");
const User = require("../../models/auth/user.model");
const Farmer = require("../../models/profiles/farmer.model");
const Buyer = require("../../models/profiles/buyer.model");
const FPO = require("../../models/profiles/fpo.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Common Helpers
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

const validateRating = (rating) => {

    if (
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5
    ) {
        throw new ApiError(
            400,
            "Rating must be between 1 and 5"
        );
    }

    return rating;
};

const verifyAccount = async (
    userId,
    roles,
    session = null
) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        role: { $in: roles },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!user) {
        throw new ApiError(403, "Access denied");
    }

    return user;
};

const withTransaction = async (operation) => {

    const session = await mongoose.startSession();

    try {

        let result;

        await session.withTransaction(async () => {
            result = await operation(session);
        });

        return result;

    } finally {

        await session.endSession();
    }
};

/* ==========================================
   Allowed Review Fields
========================================== */

const getReviewFields = (data, reviewType) => {

    const fields = {};

    if (data.rating !== undefined) {
        fields.rating = validateRating(data.rating);
    }

    for (const field of ["title", "comment"]) {

        if (data[field] !== undefined) {

            if (typeof data[field] !== "string") {
                throw new ApiError(
                    400,
                    `Invalid ${field}`
                );
            }

            fields[field] = data[field].trim();
        }
    }

    if (data.detailedRatings !== undefined) {

        if (
            !data.detailedRatings ||
            typeof data.detailedRatings !== "object" ||
            Array.isArray(data.detailedRatings)
        ) {
            throw new ApiError(
                400,
                "Invalid detailed ratings"
            );
        }

        const allowedRatings =
            reviewType === "buyer_to_seller"
                ? [
                    "productQuality",
                    "communication",
                    "delivery",
                    "valueForMoney"
                ]
                : [
                    "communication",
                    "paymentExperience"
                ];

        fields.detailedRatings = {};

        for (const key of allowedRatings) {

            if (data.detailedRatings[key] !== undefined) {

                fields.detailedRatings[key] =
                    validateRating(
                        data.detailedRatings[key]
                    );
            }
        }
    }

    return fields;
};

/* ==========================================
   Recalculate Profile Rating
   Internal Helper
========================================== */

const recalculateProfileRating = async (
    userId,
    session
) => {

    const user = await User.findById(
        userId
    ).session(session);

    if (!user) {
        throw new ApiError(404, "User not found");
    }

    const profileModels = {
        farmer: Farmer,
        buyer: Buyer,
        fpo: FPO
    };

    const Profile = profileModels[user.role];

    if (!Profile) {
        throw new ApiError(400, "Invalid profile role");
    }

    // Serialize rating updates for this profile.

    const locked = await Profile.updateOne(
        { user: userId },
        {
            $currentDate: {
                updatedAt: true
            }
        },
        {
            session,
            timestamps: false
        }
    );

    if (!locked.matchedCount) {
        throw new ApiError(409, "Profile not found");
    }

    const [stats] = await Review.aggregate([

        {
            $match: {
                reviewee: new mongoose.Types.ObjectId(
                    String(userId)
                ),
                status: "published",
                isVerifiedPurchase: true,
                deletedAt: null
            }
        },

        {
            $group: {
                _id: null,
                averageRating: { $avg: "$rating" },
                totalReviews: { $sum: 1 }
            }
        }

    ]).session(session);

    const averageRating = Number(
        (stats?.averageRating || 0).toFixed(2)
    );

    const totalReviews = stats?.totalReviews || 0;

    await Profile.updateOne(
        { user: userId },
        {
            $set: {
                averageRating,
                totalReviews
            }
        },
        {
            session,
            runValidators: true
        }
    );

    return {
        averageRating,
        totalReviews
    };
};

/* ==========================================
   Create Review
========================================== */

const createReview = async (userId, data) => {

    validateId(data.order);

    validateRating(data.rating);

    return withTransaction(async (session) => {

        const user = await verifyAccount(
            userId,
            ["buyer", "farmer", "fpo"],
            session
        );

        const order = await Order.findOne({
            _id: data.order,
            orderStatus: "completed",
            paymentStatus: "paid",
            $or: [
                { buyer: userId },
                { seller: userId }
            ]
        }).session(session);

        if (!order) {

            throw new ApiError(
                403,
                "Only completed paid orders can be reviewed"
            );
        }

        const isBuyer =
            String(order.buyer) === String(userId);

        const reviewType = isBuyer
            ? "buyer_to_seller"
            : "seller_to_buyer";

        if (
            (isBuyer && user.role !== "buyer") ||
            (!isBuyer && user.role !== order.sellerType)
        ) {

            throw new ApiError(
                403,
                "Invalid reviewer role"
            );
        }

        const reviewee = isBuyer
            ? order.seller
            : order.buyer;

        const existing = await Review.exists({
            order: order._id,
            reviewer: userId
        }).session(session);

        if (existing) {

            throw new ApiError(
                409,
                "You have already reviewed this order"
            );
        }

        let listing = null;

        if (data.listing !== undefined &&
            data.listing !== null) {

            if (!isBuyer) {

                throw new ApiError(
                    400,
                    "Seller reviews cannot target listings"
                );
            }

            validateId(data.listing);

            const item = await OrderItem.exists({
                order: order._id,
                listing: data.listing
            }).session(session);

            if (!item) {

                throw new ApiError(
                    400,
                    "Listing does not belong to this order"
                );
            }

            listing = data.listing;
        }

        try {

            const [review] = await Review.create(
                [{
                    ...getReviewFields(data, reviewType),

                    order: order._id,

                    listing,

                    reviewer: userId,

                    reviewee,

                    reviewType,

                    isVerifiedPurchase: true,

                    status: "pending"
                }],
                { session }
            );

            return review;

        } catch (error) {

            if (error.code === 11000) {

                throw new ApiError(
                    409,
                    "Review already exists"
                );
            }

            throw error;
        }
    });
};

/* ==========================================
   Update Own Review
========================================== */

const updateReview = async (
    userId,
    reviewId,
    data
) => {

    validateId(reviewId);

    return withTransaction(async (session) => {

        await verifyAccount(
            userId,
            ["buyer", "farmer", "fpo"],
            session
        );

        const review = await Review.findOne({
            _id: reviewId,
            reviewer: userId,
            deletedAt: null,
            status: {
                $in: ["pending", "published", "rejected"]
            }
        }).session(session);

        if (!review) {

            throw new ApiError(
                404,
                "Editable review not found"
            );
        }

        const fields = getReviewFields(
            data,
            review.reviewType
        );

        if (!Object.keys(fields).length) {

            throw new ApiError(
                400,
                "No valid review fields provided"
            );
        }

        review.set(fields);

        review.isEdited = true;
        review.editedAt = new Date();

        // Edited reviews require moderation again.

        review.status = "pending";
        review.publishedAt = null;
        review.moderatedBy = null;
        review.moderatedAt = null;
        review.moderationReason = null;

        await review.save({ session });

        await recalculateProfileRating(
            review.reviewee,
            session
        );

        return review;
    });
};

/* ==========================================
   Moderate Review - Admin Only
========================================== */

const moderateReview = async (
    adminId,
    reviewId,
    data
) => {

    validateId(reviewId);

    const decisions = {
        approve: "published",
        reject: "rejected",
        hide: "hidden"
    };

    if (!Object.hasOwn(decisions, data.decision)) {

        throw new ApiError(
            400,
            "Invalid moderation decision"
        );
    }

    if (
        data.decision !== "approve" &&
        (
            typeof data.reason !== "string" ||
            !data.reason.trim()
        )
    ) {

        throw new ApiError(
            400,
            "Moderation reason required"
        );
    }

    return withTransaction(async (session) => {

        await verifyAccount(
            adminId,
            ["admin"],
            session
        );

        const review = await Review.findOne({
            _id: reviewId,
            deletedAt: null
        }).session(session);

        if (!review) {

            throw new ApiError(
                404,
                "Review not found"
            );
        }

        if (data.decision === "approve") {

            const order = await Order.exists({
                _id: review.order,
                orderStatus: "completed",
                paymentStatus: "paid"
            }).session(session);

            if (
                !order ||
                !review.isVerifiedPurchase
            ) {

                throw new ApiError(
                    409,
                    "Review is not eligible for publication"
                );
            }
        }

        review.status = decisions[data.decision];

        review.moderatedBy = adminId;
        review.moderatedAt = new Date();

        review.moderationReason =
            data.decision === "approve"
                ? null
                : data.reason.trim();

        review.publishedAt =
            data.decision === "approve"
                ? new Date()
                : null;

        await review.save({ session });

        const ratingStats =
            await recalculateProfileRating(
                review.reviewee,
                session
            );

        return {
            review,
            ratingStats
        };
    });
};

/* ==========================================
   Respond to Review
========================================== */

const respondToReview = async (
    userId,
    reviewId,
    message
) => {

    validateId(reviewId);

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    if (
        typeof message !== "string" ||
        !message.trim() ||
        message.length > 500
    ) {

        throw new ApiError(
            400,
            "Valid response message required"
        );
    }

    const review = await Review.findOneAndUpdate(
        {
            _id: reviewId,
            reviewee: userId,
            status: "published",
            deletedAt: null,
            $or: [
                { "response.message": null },
                { "response.message": "" }
            ]
        },
        {
            $set: {
                "response.message": message.trim(),
                "response.respondedAt": new Date()
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!review) {

        throw new ApiError(
            409,
            "Review unavailable or already answered"
        );
    }

    return review;
};

/* ==========================================
   Delete Own Review - Soft Delete
========================================== */

const deleteReview = async (
    userId,
    reviewId
) => {

    validateId(reviewId);

    return withTransaction(async (session) => {

        await verifyAccount(
            userId,
            ["buyer", "farmer", "fpo"],
            session
        );

        const review = await Review.findOne({
            _id: reviewId,
            reviewer: userId,
            deletedAt: null
        }).session(session);

        if (!review) {

            throw new ApiError(
                404,
                "Review not found"
            );
        }

        review.deletedAt = new Date();
        review.status = "hidden";
        review.publishedAt = null;

        await review.save({ session });

        await recalculateProfileRating(
            review.reviewee,
            session
        );

        return {
            message: "Review deleted successfully"
        };
    });
};

/* ==========================================
   Public Review Projection
========================================== */

const publicFields =

    "listing reviewer reviewee reviewType " +
    "rating detailedRatings title comment " +
    "images response isVerifiedPurchase " +
    "isEdited publishedAt createdAt";

/* ==========================================
   Get Public Review By ID
========================================== */

const getReviewById = async (reviewId) => {

    validateId(reviewId);

    const review = await Review.findOne({
        _id: reviewId,
        status: "published",
        isVerifiedPurchase: true,
        deletedAt: null
    })
        .select(publicFields)
        .populate(
            "reviewer",
            "fullName profileImage"
        )
        .populate(
            "reviewee",
            "fullName profileImage"
        );

    if (!review) {

        throw new ApiError(
            404,
            "Review not found"
        );
    }

    return review;
};

/* ==========================================
   Get Public Reviews
   Internal Helper
========================================== */

const getPublicReviews = async (
    baseFilter,
    query = {}
) => {

    const { page, limit, skip } =
        getPagination(query);

    const filter = {
        ...baseFilter,
        status: "published",
        isVerifiedPurchase: true,
        deletedAt: null
    };

    if (query.rating !== undefined) {

        filter.rating = validateRating(
            Number(query.rating)
        );
    }

    const [reviews, total] = await Promise.all([

        Review.find(filter)
            .select(publicFields)
            .populate(
                "reviewer",
                "fullName profileImage"
            )
            .sort({
                publishedAt: -1,
                _id: -1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Review.countDocuments(filter)
    ]);

    return {
        reviews,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get User Reviews
========================================== */

const getUserReviews = async (
    userId,
    query = {}
) => {

    validateId(userId);

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    return getPublicReviews(
        { reviewee: userId },
        query
    );
};

/* ==========================================
   Get Listing Reviews
========================================== */

const getListingReviews = async (
    listingId,
    query = {}
) => {

    validateId(listingId);

    return getPublicReviews(
        {
            listing: listingId,
            reviewType: "buyer_to_seller"
        },
        query
    );
};

/* ==========================================
   Get My Reviews
========================================== */

const getMyReviews = async (
    userId,
    query = {}
) => {

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    const { page, limit, skip } =
        getPagination(query);

    const direction = query.direction || "given";

    if (!["given", "received"].includes(direction)) {

        throw new ApiError(
            400,
            "Invalid review direction"
        );
    }

    const filter = {
        deletedAt: null
    };

    if (direction === "given") {

        filter.reviewer = userId;

    } else {

        filter.reviewee = userId;
        filter.status = "published";
        filter.isVerifiedPurchase = true;
    }

    const projection = direction === "given"
        ? "-moderatedBy"
        : publicFields;

    const [reviews, total] = await Promise.all([

        Review.find(filter)
            .select(projection)
            .populate(
                "reviewer",
                "fullName profileImage"
            )
            .populate(
                "reviewee",
                "fullName profileImage"
            )
            .sort({
                createdAt: -1,
                _id: -1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Review.countDocuments(filter)
    ]);

    return {
        reviews,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Rating Summary
========================================== */

const getRatingSummary = async (userId) => {

    validateId(userId);

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    const stats = await Review.aggregate([

        {
            $match: {
                reviewee: new mongoose.Types.ObjectId(
                    String(userId)
                ),
                status: "published",
                isVerifiedPurchase: true,
                deletedAt: null
            }
        },

        {
            $group: {
                _id: "$rating",
                count: { $sum: 1 }
            }
        }
    ]);

    const distribution = {
        1: 0,
        2: 0,
        3: 0,
        4: 0,
        5: 0
    };

    let totalReviews = 0;
    let totalRating = 0;

    for (const item of stats) {

        distribution[item._id] = item.count;

        totalReviews += item.count;

        totalRating += item._id * item.count;
    }

    return {

        userId,

        averageRating: totalReviews
            ? Number(
                (totalRating / totalReviews).toFixed(2)
            )
            : 0,

        totalReviews,

        distribution
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    createReview,

    updateReview,

    moderateReview,

    respondToReview,

    deleteReview,

    getReviewById,

    getUserReviews,

    getListingReviews,

    getMyReviews,

    getRatingSummary
};
