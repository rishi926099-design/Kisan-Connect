const mongoose = require("mongoose");

const User = require("../../models/auth/user.model");
const Session = require("../../models/auth/session.model");

const Farmer = require("../../models/profiles/farmer.model");
const Buyer = require("../../models/profiles/buyer.model");
const FPO = require("../../models/profiles/fpo.model");

const Listing = require("../../models/marketplace/listing.model");
const Order = require("../../models/orders/order.model");
const Payment = require("../../models/payments/payment.model");
const Review = require("../../models/reviews/review.model");

const AuditService = require("../audit/auditLog.service");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Constants
========================================== */

const PROFILE_MODELS = {
    farmer: Farmer,
    buyer: Buyer,
    fpo: FPO
};

const PROFILE_RESOURCES = {
    farmer: "Farmer",
    buyer: "Buyer",
    fpo: "FPO"
};

const USER_ROLES = [
    "farmer",
    "buyer",
    "fpo",
    "admin"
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
   Validate Reason
========================================== */

const validateReason = (reason) => {

    if (
        typeof reason !== "string" ||
        !reason.trim() ||
        reason.length > 500
    ) {

        throw new ApiError(
            400,
            "Valid reason required"
        );
    }

    return reason.trim();
};

/* ==========================================
   Verify Admin
========================================== */

const verifyAdmin = async (
    adminId,
    session = null
) => {

    validateId(adminId);

    const admin = await User.findOne({
        _id: adminId,
        role: "admin",
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!admin) {

        throw new ApiError(
            403,
            "Admin access required"
        );
    }

    return admin;
};

/* ==========================================
   Transaction Helper
========================================== */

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
   Pagination Helper
========================================== */

const paginateRecords = async (
    Model,
    filter,
    query = {},
    projection = null
) => {

    const { page, limit, skip } =
        getPagination(query);

    const recordsQuery = Model.find(filter)
        .sort({
            createdAt: -1,
            _id: -1
        })
        .skip(skip)
        .limit(limit);

    if (projection) {

        recordsQuery.select(projection);
    }

    const [records, total] = await Promise.all([

        recordsQuery.lean(),

        Model.countDocuments(filter)
    ]);

    return {

        records,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get All Users
========================================== */

const getAllUsers = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    const filter = {
        deletedAt: null
    };

    if (query.role !== undefined) {

        if (!USER_ROLES.includes(query.role)) {

            throw new ApiError(
                400,
                "Invalid user role"
            );
        }

        filter.role = query.role;
    }

    if (query.status !== undefined) {

        switch (query.status) {

            case "active":

                filter.isActive = true;
                filter.isBlocked = false;

                break;

            case "blocked":

                filter.isBlocked = true;

                break;

            case "inactive":

                filter.isActive = false;
                filter.isBlocked = false;

                break;

            default:

                throw new ApiError(
                    400,
                    "Invalid user status"
                );
        }
    }

    if (query.search !== undefined) {

        if (
            typeof query.search !== "string" ||
            query.search.length > 100
        ) {

            throw new ApiError(
                400,
                "Invalid search query"
            );
        }

        const search = query.search
            .trim()
            .replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

        if (search) {

            filter.$or = [

                {
                    fullName: {
                        $regex: search,
                        $options: "i"
                    }
                },

                {
                    email: {
                        $regex: search,
                        $options: "i"
                    }
                },

                {
                    phone: {
                        $regex: search
                    }
                }
            ];
        }
    }

    return paginateRecords(
        User,
        filter,
        query,
        "-password -passwordChangedAt"
    );
};

/* ==========================================
   Get User Details
========================================== */

const getUserDetails = async (
    adminId,
    userId
) => {

    await verifyAdmin(adminId);

    validateId(userId);

    const user = await User.findById(userId)
        .select("-password -passwordChangedAt")
        .lean();

    if (!user) {

        throw new ApiError(
            404,
            "User not found"
        );
    }

    const Profile = PROFILE_MODELS[user.role];

    const profile = Profile

        ? await Profile.findOne({
            user: userId
        }).lean()

        : null;

    const activeSessions =
        await Session.countDocuments({
            user: userId,
            isRevoked: false,
            expiresAt: {
                $gt: new Date()
            }
        });

    return {

        user,

        profile,

        activeSessions
    };
};

/* ==========================================
   Block User
========================================== */

const blockUser = async (
    adminId,
    userId,
    reason
) => {

    validateId(userId);

    validateReason(reason);

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const user = await User.findOneAndUpdate(
            {
                _id: userId,

                role: {
                    $in: ["farmer", "buyer", "fpo"]
                },

                isBlocked: false,

                deletedAt: null
            },
            {
                $set: {
                    isBlocked: true
                }
            },
            {
                new: true,
                session,
                runValidators: true
            }
        );

        if (!user) {

            throw new ApiError(
                409,
                "User cannot be blocked"
            );
        }

        const revoked = await Session.updateMany(
            {
                user: userId,
                isRevoked: false
            },
            {
                $set: {

                    isRevoked: true,

                    revokedAt: new Date(),

                    revokeReason: "account_blocked"
                }
            },
            { session }
        );

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: "block",

                resource: "User",

                resourceId: userId,

                description: "Admin blocked user account",

                severity: "high",

                changes: [{
                    field: "isBlocked",
                    oldValue: false,
                    newValue: true
                }]
            },
            session
        );

        return {

            user,

            revokedSessions:
                revoked.modifiedCount,

            message: "User blocked successfully"
        };
    });
};

/* ==========================================
   Unblock User
========================================== */

const unblockUser = async (
    adminId,
    userId
) => {

    validateId(userId);

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const user = await User.findOneAndUpdate(
            {
                _id: userId,

                role: {
                    $in: ["farmer", "buyer", "fpo"]
                },

                isBlocked: true,

                deletedAt: null
            },
            {
                $set: {
                    isBlocked: false
                }
            },
            {
                new: true,
                session,
                runValidators: true
            }
        );

        if (!user) {

            throw new ApiError(
                409,
                "User cannot be unblocked"
            );
        }

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: "unblock",

                resource: "User",

                resourceId: userId,

                description: "Admin unblocked user account",

                severity: "medium",

                changes: [{
                    field: "isBlocked",
                    oldValue: true,
                    newValue: false
                }]
            },
            session
        );

        return {

            user,

            message: "User unblocked successfully"
        };
    });
};

/* ==========================================
   Get Pending Profile Verifications
========================================== */

const getPendingVerifications = async (
    adminId,
    role,
    query = {}
) => {

    await verifyAdmin(adminId);

    if (!Object.hasOwn(PROFILE_MODELS, role)) {

        throw new ApiError(
            400,
            "Invalid profile role"
        );
    }

    const Profile = PROFILE_MODELS[role];

    const { page, limit, skip } =
        getPagination(query);

    const filter = {
        verificationStatus: "pending"
    };

    const [profiles, total] = await Promise.all([

        Profile.find(filter)
            .populate(
                "user",
                "fullName email phone role isActive isBlocked isEmailVerified isPhoneVerified"
            )
            .sort({
                createdAt: 1,
                _id: 1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Profile.countDocuments(filter)
    ]);

    return {

        profiles,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Verify or Reject Profile
========================================== */

const verifyProfile = async (
    adminId,
    role,
    profileId,
    data
) => {

    validateId(profileId);

    if (!Object.hasOwn(PROFILE_MODELS, role)) {

        throw new ApiError(
            400,
            "Invalid profile role"
        );
    }

    if (
        !["verified", "rejected"]
            .includes(data.status)
    ) {

        throw new ApiError(
            400,
            "Invalid verification status"
        );
    }

    if (data.status === "rejected") {

        validateReason(data.reason);
    }

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const Profile = PROFILE_MODELS[role];

        const profile = await Profile.findOne({
            _id: profileId,
            verificationStatus: "pending"
        }).session(session);

        if (!profile) {

            throw new ApiError(
                409,
                "Pending profile not found"
            );
        }

        const user = await User.findOne({
            _id: profile.user,
            role,
            isActive: true,
            isBlocked: false,
            deletedAt: null
        }).session(session);

        if (!user) {

            throw new ApiError(
                409,
                "Profile account is unavailable"
            );
        }

        if (
            data.status === "verified" &&
            !user.isEmailVerified
        ) {

            throw new ApiError(
                409,
                "Email verification required"
            );
        }

        profile.verificationStatus =
            data.status;

        profile.verifiedAt =
            data.status === "verified"
                ? new Date()
                : null;

        await profile.save({ session });

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: data.status === "verified"
                    ? "approve"
                    : "reject",

                resource: PROFILE_RESOURCES[role],

                resourceId: profileId,

                description: "Admin reviewed profile verification",

                changes: [{
                    field: "verificationStatus",
                    oldValue: "pending",
                    newValue: data.status
                }]
            },
            session
        );

        return profile;
    });
};

/* ==========================================
   Get Pending Listings
========================================== */

const getPendingListings = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    const { page, limit, skip } =
        getPagination(query);

    const filter = {

        status: "pending",

        deletedAt: null
    };

    const [listings, total] = await Promise.all([

        Listing.find(filter)
            .populate(
                "seller",
                "fullName role isActive isBlocked"
            )
            .populate(
                "category",
                "name slug isActive"
            )
            .sort({
                createdAt: 1,
                _id: 1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Listing.countDocuments(filter)
    ]);

    return {

        listings,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Set Featured Listing
========================================== */

const setFeaturedListing = async (
    adminId,
    listingId,
    isFeatured
) => {

    validateId(listingId);

    if (typeof isFeatured !== "boolean") {

        throw new ApiError(
            400,
            "Invalid featured status"
        );
    }

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const filter = {
            _id: listingId,
            deletedAt: null
        };

        if (isFeatured) {

            filter.status = "active";

            filter.availableQuantity = {
                $gt: 0
            };

            filter.$or = [
                { expiryDate: null },
                {
                    expiryDate: {
                        $gt: new Date()
                    }
                }
            ];
        }

        const listing = await Listing.findOneAndUpdate(
            filter,
            {
                $set: {
                    isFeatured
                }
            },
            {
                new: true,
                session,
                runValidators: true
            }
        );

        if (!listing) {

            throw new ApiError(
                409,
                "Listing is not eligible"
            );
        }

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: "update",

                resource: "Listing",

                resourceId: listingId,

                description: isFeatured
                    ? "Admin featured listing"
                    : "Admin removed featured listing"
            },
            session
        );

        return listing;
    });
};

/* ==========================================
   Get All Orders
========================================== */

const getAllOrders = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    const filter = {};

    const orderStatuses = [

        "pending",
        "confirmed",
        "processing",
        "ready_for_pickup",
        "shipped",
        "in_transit",
        "delivered",
        "completed",
        "cancelled",
        "disputed"
    ];

    const paymentStatuses = [

        "pending",
        "processing",
        "paid",
        "failed",
        "partially_refunded",
        "refunded"
    ];

    if (query.orderStatus !== undefined) {

        if (!orderStatuses.includes(query.orderStatus)) {

            throw new ApiError(
                400,
                "Invalid order status"
            );
        }

        filter.orderStatus = query.orderStatus;
    }

    if (query.paymentStatus !== undefined) {

        if (!paymentStatuses.includes(query.paymentStatus)) {

            throw new ApiError(
                400,
                "Invalid payment status"
            );
        }

        filter.paymentStatus = query.paymentStatus;
    }

    if (query.buyerId !== undefined) {

        validateId(query.buyerId);

        filter.buyer = query.buyerId;
    }

    if (query.sellerId !== undefined) {

        validateId(query.sellerId);

        filter.seller = query.sellerId;
    }

    return paginateRecords(
        Order,
        filter,
        query
    );
};

/* ==========================================
   Get All Payments
========================================== */

const getAllPayments = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    const filter = {};

    const statuses = [

        "pending",
        "processing",
        "authorized",
        "paid",
        "failed",
        "cancelled",
        "partially_refunded",
        "refunded"
    ];

    if (query.status !== undefined) {

        if (!statuses.includes(query.status)) {

            throw new ApiError(
                400,
                "Invalid payment status"
            );
        }

        filter.status = query.status;
    }

    if (query.orderId !== undefined) {

        validateId(query.orderId);

        filter.order = query.orderId;
    }

    return paginateRecords(
        Payment,
        filter,
        query,
        "-idempotencyKey"
    );
};

/* ==========================================
   Get Pending Reviews
========================================== */

const getPendingReviews = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    return paginateRecords(
        Review,
        {
            status: "pending",
            deletedAt: null
        },
        query
    );
};

/* ==========================================
   Open Order Dispute
========================================== */

const openOrderDispute = async (
    adminId,
    orderId,
    reason
) => {

    validateId(orderId);

    validateReason(reason);

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const order = await Order.findOne({
            _id: orderId,

            paymentStatus: "paid",

            orderStatus: {
                $in: [
                    "confirmed",
                    "processing",
                    "ready_for_pickup",
                    "shipped",
                    "in_transit",
                    "delivered"
                ]
            }
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Order is not eligible for dispute"
            );
        }

        const previousStatus =
            order.orderStatus;

        order.orderStatus = "disputed";

        await order.save({ session });

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: "status_change",

                resource: "Order",

                resourceId: orderId,

                description: "Admin opened order dispute",

                severity: "high",

                changes: [{
                    field: "orderStatus",
                    oldValue: previousStatus,
                    newValue: "disputed"
                }]
            },
            session
        );

        return order;
    });
};

/* ==========================================
   Get Disputed Orders
========================================== */

const getDisputedOrders = async (
    adminId,
    query = {}
) => {

    await verifyAdmin(adminId);

    return paginateRecords(
        Order,
        {
            orderStatus: "disputed"
        },
        query
    );
};

/* ==========================================
   Recalculate Trust Score
========================================== */

const recalculateTrustScore = async (
    adminId,
    userId
) => {

    validateId(userId);

    return withTransaction(async (session) => {

        await verifyAdmin(
            adminId,
            session
        );

        const user = await User.findOne({
            _id: userId,
            role: {
                $in: ["farmer", "buyer", "fpo"]
            },
            isActive: true,
            isBlocked: false,
            deletedAt: null
        }).session(session);

        if (!user) {

            throw new ApiError(
                404,
                "Eligible user not found"
            );
        }

        const Profile = PROFILE_MODELS[user.role];

        const profile = await Profile.findOne({
            user: userId
        }).session(session);

        if (!profile) {

            throw new ApiError(
                404,
                "Profile not found"
            );
        }

        const orderFilter =
            user.role === "buyer"
                ? { buyer: userId }
                : { seller: userId };

        const completedOrders =
            await Order.countDocuments({
                ...orderFilter,
                orderStatus: "completed",
                paymentStatus: "paid"
            }).session(session);

        const unsuccessfulOrders =
            await Order.countDocuments({
                ...orderFilter,
                orderStatus: {
                    $in: ["cancelled", "disputed"]
                }
            }).session(session);

        const totalEvaluatedOrders =
            completedOrders + unsuccessfulOrders;

        const verificationScore =
            profile.verificationStatus === "verified"
                ? 20
                : 0;

        const emailScore =
            user.isEmailVerified ? 5 : 0;

        const phoneScore =
            user.isPhoneVerified ? 5 : 0;

        // Reduce the influence of very few reviews.

        const reviewConfidence = Math.min(
            (profile.totalReviews || 0) / 10,
            1
        );

        const ratingScore =
            ((profile.averageRating || 0) / 5) *
            40 *
            reviewConfidence;

        const completionRate =
            totalEvaluatedOrders > 0
                ? completedOrders / totalEvaluatedOrders
                : 0;

        const orderConfidence = Math.min(
            totalEvaluatedOrders / 10,
            1
        );

        const orderScore =
            completionRate *
            30 *
            orderConfidence;

        const trustScore = Math.max(
            0,
            Math.min(
                100,
                Math.round(
                    verificationScore +
                    emailScore +
                    phoneScore +
                    ratingScore +
                    orderScore
                )
            )
        );

        profile.trustScore = trustScore;

        await profile.save({ session });

        await AuditService.createAuditLog(
            {
                user: adminId,

                action: "update",

                resource: PROFILE_RESOURCES[user.role],

                resourceId: profile._id,

                description: "Profile trust score recalculated"
            },
            session
        );

        return {

            userId,

            role: user.role,

            trustScore,

            completedOrders,

            unsuccessfulOrders,

            breakdown: {

                verificationScore,

                emailScore,

                phoneScore,

                ratingScore:
                    Number(ratingScore.toFixed(2)),

                orderScore:
                    Number(orderScore.toFixed(2))
            }
        };
    });
};

/* ==========================================
   Get Admin Overview
========================================== */

const getAdminOverview = async (adminId) => {

    await verifyAdmin(adminId);

    const activeFilter = {

        isActive: true,

        isBlocked: false,

        deletedAt: null
    };

    const [

        totalUsers,

        activeUsers,

        blockedUsers,

        totalFarmers,

        totalBuyers,

        totalFpos,

        pendingFarmers,

        pendingBuyers,

        pendingFpos,

        activeListings,

        pendingListings,

        totalOrders,

        completedOrders,

        disputedOrders,

        pendingReviews

    ] = await Promise.all([

        User.countDocuments({
            deletedAt: null
        }),

        User.countDocuments(activeFilter),

        User.countDocuments({
            isBlocked: true,
            deletedAt: null
        }),

        Farmer.countDocuments(),

        Buyer.countDocuments(),

        FPO.countDocuments(),

        Farmer.countDocuments({
            verificationStatus: "pending"
        }),

        Buyer.countDocuments({
            verificationStatus: "pending"
        }),

        FPO.countDocuments({
            verificationStatus: "pending"
        }),

        Listing.countDocuments({
            status: "active",
            deletedAt: null,
            availableQuantity: {
                $gt: 0
            },
            $or: [
                { expiryDate: null },
                {
                    expiryDate: {
                        $gt: new Date()
                    }
                }
            ]
        }),

        Listing.countDocuments({
            status: "pending",
            deletedAt: null
        }),

        Order.countDocuments(),

        Order.countDocuments({
            orderStatus: "completed"
        }),

        Order.countDocuments({
            orderStatus: "disputed"
        }),

        Review.countDocuments({
            status: "pending",
            deletedAt: null
        })
    ]);

    return {

        users: {

            total: totalUsers,

            active: activeUsers,

            blocked: blockedUsers
        },

        profiles: {

            farmers: totalFarmers,

            buyers: totalBuyers,

            fpos: totalFpos
        },

        pendingVerifications: {

            farmers: pendingFarmers,

            buyers: pendingBuyers,

            fpos: pendingFpos,

            total:
                pendingFarmers +
                pendingBuyers +
                pendingFpos
        },

        marketplace: {

            activeListings,

            pendingListings
        },

        orders: {

            total: totalOrders,

            completed: completedOrders,

            disputed: disputedOrders
        },

        pendingReviews
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    getAllUsers,

    getUserDetails,

    blockUser,

    unblockUser,

    getPendingVerifications,

    verifyProfile,

    getPendingListings,

    setFeaturedListing,

    getAllOrders,

    getAllPayments,

    getPendingReviews,

    openOrderDispute,

    getDisputedOrders,

    recalculateTrustScore,

    getAdminOverview
};
