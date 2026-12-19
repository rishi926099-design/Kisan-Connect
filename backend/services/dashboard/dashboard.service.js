const mongoose = require("mongoose");

const User = require("../../models/auth/user.model");

const Farmer = require("../../models/profiles/farmer.model");
const Buyer = require("../../models/profiles/buyer.model");
const FPO = require("../../models/profiles/fpo.model");

const Listing = require("../../models/marketplace/listing.model");
const Offer = require("../../models/marketplace/offer.model");

const Order = require("../../models/orders/order.model");
const Payment = require("../../models/payments/payment.model");

const Delivery = require("../../models/logistics/delivery.model");
const Review = require("../../models/reviews/review.model");

const Notification = require("../../models/notifications/notification.model");
const AuditLog = require("../../models/audit/auditLog.model");

const AdminService = require("../admin/admin.service");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   Constants
========================================== */

const ACTIVE_ORDER_STATUSES = [
    "pending",
    "confirmed",
    "processing",
    "ready_for_pickup",
    "shipped",
    "in_transit",
    "delivered"
];

const ACTIVE_DELIVERY_STATUSES = [
    "pending",
    "assigned",
    "ready_for_pickup",
    "picked_up",
    "in_transit",
    "out_for_delivery"
];

/* ==========================================
   Verify Dashboard Access
========================================== */

const verifyAccount = async (userId, roles) => {

    if (!mongoose.isObjectIdOrHexString(userId)) {

        throw new ApiError(
            400,
            "Invalid user ID"
        );
    }

    const user = await User.findOne({

        _id: userId,

        role: { $in: roles },

        isActive: true,

        isBlocked: false,

        deletedAt: null

    }).select(
        "fullName role profileImage isEmailVerified isPhoneVerified"
    ).lean();

    if (!user) {

        throw new ApiError(
            403,
            "Dashboard access denied"
        );
    }

    return user;
};

/* ==========================================
   Convert Object ID
========================================== */

const toObjectId = (id) => {

    return new mongoose.Types.ObjectId(
        String(id)
    );
};

/* ==========================================
   Format Money
========================================== */

const formatMoney = (amount = 0) => {

    if (!Number.isSafeInteger(amount)) {

        throw new ApiError(
            500,
            "Invalid financial aggregate"
        );
    }

    return {

        amountInPaise: amount,

        amountInRupees: amount / 100,

        currency: "INR"
    };
};

/* ==========================================
   Get Reporting Period
========================================== */

const getReportingPeriod = (query = {}) => {

    const days = Number(query.days ?? 30);

    if (
        !Number.isInteger(days) ||
        ![7, 30, 90, 365].includes(days)
    ) {

        throw new ApiError(
            400,
            "Reporting period must be 7, 30, 90 or 365 days"
        );
    }

    const to = new Date();

    const from = new Date(
        to.getTime() - days * 86400000
    );

    return {
        days,
        from,
        to
    };
};

/* ==========================================
   Get Notification Summary
========================================== */

const getNotificationSummary = async (userId) => {

    const filter = {

        recipient: userId,

        isArchived: false,

        deletedAt: null,

        $or: [

            { expiresAt: null },

            {
                expiresAt: {
                    $gt: new Date()
                }
            }
        ]
    };

    const [unreadCount, recent] =
        await Promise.all([

            Notification.countDocuments({
                ...filter,
                isRead: false
            }),

            Notification.find(filter)
                .select(
                    "title message type priority isRead actionUrl createdAt"
                )
                .sort({
                    createdAt: -1,
                    _id: -1
                })
                .limit(5)
                .lean()
        ]);

    return {

        unreadCount,

        recent
    };
};

/* ==========================================
   Get Order Statistics
========================================== */

const getOrderStats = async (filter) => {

    const records = await Order.aggregate([

        {
            $match: filter
        },

        {
            $group: {

                _id: "$orderStatus",

                count: { $sum: 1 }
            }
        }
    ]);

    const byStatus = {};

    let total = 0;

    let active = 0;

    for (const item of records) {

        byStatus[item._id] = item.count;

        total += item.count;

        if (
            ACTIVE_ORDER_STATUSES
                .includes(item._id)
        ) {

            active += item.count;
        }
    }

    return {

        total,

        active,

        pending: byStatus.pending || 0,

        completed: byStatus.completed || 0,

        cancelled: byStatus.cancelled || 0,

        disputed: byStatus.disputed || 0,

        byStatus
    };
};

/* ==========================================
   Get Verified Payment Totals
========================================== */

const getPaymentTotals = async (
    filter,
    period = null
) => {

    const match = {

        ...filter,

        isVerified: true,

        status: {
            $in: [
                "paid",
                "partially_refunded",
                "refunded"
            ]
        }
    };

    if (period) {

        match.paidAt = {

            $gte: period.from,

            $lte: period.to
        };
    }

    const [result] = await Payment.aggregate([

        {
            $match: match
        },

        {
            $group: {

                _id: null,

                grossAmount: {
                    $sum: "$amount"
                },

                refundedAmount: {
                    $sum: "$refundedAmount"
                },

                totalPayments: {
                    $sum: 1
                }
            }
        }
    ]);

    const grossAmount =
        result?.grossAmount || 0;

    const refundedAmount =
        result?.refundedAmount || 0;

    return {

        grossAmount:
            formatMoney(grossAmount),

        refundedAmount:
            formatMoney(refundedAmount),

        netAmount:
            formatMoney(
                grossAmount - refundedAmount
            ),

        totalPayments:
            result?.totalPayments || 0
    };
};

/* ==========================================
   Get Payment Trend
========================================== */

const getPaymentTrend = async (
    filter,
    period
) => {

    const records = await Payment.aggregate([

        {
            $match: {

                ...filter,

                isVerified: true,

                status: {
                    $in: [
                        "paid",
                        "partially_refunded",
                        "refunded"
                    ]
                },

                paidAt: {

                    $gte: period.from,

                    $lte: period.to
                }
            }
        },

        {
            $group: {

                _id: {
                    $dateToString: {

                        format: "%Y-%m-%d",

                        date: "$paidAt",

                        timezone: "Asia/Kolkata"
                    }
                },

                grossAmount: {
                    $sum: "$amount"
                },

                refundedAmount: {
                    $sum: "$refundedAmount"
                },

                transactions: {
                    $sum: 1
                }
            }
        },

        {
            $sort: { _id: 1 }
        }
    ]);

    return records.map(item => ({

        date: item._id,

        grossAmount:
            formatMoney(item.grossAmount),

        refundedAmount:
            formatMoney(item.refundedAmount),

        netAmount:
            formatMoney(
                item.grossAmount -
                item.refundedAmount
            ),

        transactions: item.transactions
    }));
};

/* ==========================================
   Get Recent Orders
========================================== */

const getRecentOrders = async (filter) => {

    return Order.find(filter)

        .select(
            "orderNumber buyer seller totalAmount currency orderStatus paymentStatus deliveryMethod createdAt"
        )

        .populate(
            "buyer",
            "fullName profileImage"
        )

        .populate(
            "seller",
            "fullName profileImage"
        )

        .sort({
            createdAt: -1,
            _id: -1
        })

        .limit(5)

        .lean();
};

/* ==========================================
   Get Listing Statistics
========================================== */

const getListingStats = async (sellerId) => {

    const records = await Listing.aggregate([

        {
            $match: {

                seller: toObjectId(sellerId),

                deletedAt: null
            }
        },

        {
            $group: {

                _id: "$status",

                count: { $sum: 1 },

                views: { $sum: "$views" }
            }
        }
    ]);

    const byStatus = {};

    let total = 0;

    let totalViews = 0;

    for (const item of records) {

        byStatus[item._id] = item.count;

        total += item.count;

        totalViews += item.views;
    }

    const active = await Listing.countDocuments({

        seller: sellerId,

        deletedAt: null,

        status: "active",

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
    });

    return {

        total,

        active,

        pending: byStatus.pending || 0,

        draft: byStatus.draft || 0,

        soldOut: byStatus.sold_out || 0,

        rejected: byStatus.rejected || 0,

        totalViews,

        byStatus
    };
};

/* ==========================================
   Get Offer Statistics
========================================== */

const getOfferStats = async (filter) => {

    const records = await Offer.aggregate([

        {
            $match: filter
        },

        {
            $group: {

                _id: "$status",

                count: { $sum: 1 }
            }
        }
    ]);

    const byStatus = {};

    let total = 0;

    for (const item of records) {

        byStatus[item._id] = item.count;

        total += item.count;
    }

    const actionable = await Offer.countDocuments({

        ...filter,

        status: {
            $in: ["pending", "countered"]
        },

        expiresAt: {
            $gt: new Date()
        }
    });

    return {

        total,

        actionable,

        pending: byStatus.pending || 0,

        accepted: byStatus.accepted || 0,

        countered: byStatus.countered || 0,

        rejected: byStatus.rejected || 0,

        converted: byStatus.converted || 0,

        byStatus
    };
};

/* ==========================================
   Get Delivery Statistics
========================================== */

const getDeliveryStats = async (filter) => {

    const records = await Delivery.aggregate([

        {
            $match: filter
        },

        {
            $group: {

                _id: "$status",

                count: { $sum: 1 }
            }
        }
    ]);

    const byStatus = {};

    let total = 0;

    let active = 0;

    for (const item of records) {

        byStatus[item._id] = item.count;

        total += item.count;

        if (
            ACTIVE_DELIVERY_STATUSES
                .includes(item._id)
        ) {

            active += item.count;
        }
    }

    return {

        total,

        active,

        readyForPickup:
            byStatus.ready_for_pickup || 0,

        inTransit:
            byStatus.in_transit || 0,

        delivered:
            byStatus.delivered || 0,

        failed:
            byStatus.failed || 0,

        byStatus
    };
};

/* ==========================================
   Get Profile Summary
========================================== */

const getProfileSummary = (profile) => {

    if (!profile) {

        return {

            profileCreated: false,

            verificationStatus: "pending",

            trustScore: 0,

            averageRating: 0,

            totalReviews: 0
        };
    }

    return {

        profileCreated: true,

        verificationStatus:
            profile.verificationStatus,

        trustScore:
            profile.trustScore || 0,

        averageRating:
            profile.averageRating || 0,

        totalReviews:
            profile.totalReviews || 0
    };
};

/* ==========================================
   Common Seller Dashboard
========================================== */

const getSellerDashboard = async (
    userId,
    role,
    query = {}
) => {

    const user = await verifyAccount(
        userId,
        [role]
    );

    const period = getReportingPeriod(query);

    const sellerId = toObjectId(userId);

    const Profile = role === "farmer"
        ? Farmer
        : FPO;

    const filter = {
        seller: sellerId
    };

    const [

        profile,

        listings,

        orders,

        offers,

        deliveries,

        lifetimePayments,

        periodPayments,

        paymentTrend,

        recentOrders,

        recentListings,

        notifications

    ] = await Promise.all([

        Profile.findOne({
            user: userId
        }).lean(),

        getListingStats(sellerId),

        getOrderStats(filter),

        getOfferStats(filter),

        getDeliveryStats(filter),

        getPaymentTotals(filter),

        getPaymentTotals(filter, period),

        getPaymentTrend(filter, period),

        getRecentOrders(filter),

        Listing.find({
            seller: userId,
            deletedAt: null
        })
            .select(
                "listingId title cropName quantity availableQuantity unit pricePerUnit status views createdAt"
            )
            .sort({
                createdAt: -1,
                _id: -1
            })
            .limit(5)
            .lean(),

        getNotificationSummary(userId)
    ]);

    const dashboard = {

        user,

        period,

        profile:
            getProfileSummary(profile),

        listings,

        orders,

        offers,

        deliveries,

        sales: {

            lifetimePayments,

            periodPayments,

            paymentTrend
        },

        recentOrders,

        recentListings,

        notifications
    };

    if (role === "farmer") {

        dashboard.farming = {

            farmerId:
                profile?.farmerId || null,

            farmingType:
                profile?.farmingType || null,

            totalCrops:
                profile?.crops?.length || 0,

            farmingExperience:
                profile?.farmingExperience || 0
        };
    }

    if (role === "fpo") {

        dashboard.organization = {

            fpoId:
                profile?.fpoId || null,

            organizationName:
                profile?.organizationName || null,

            totalMembers:
                profile?.members?.length || 0,

            totalMajorCrops:
                profile?.majorCrops?.length || 0,

            storageCapacity:
                profile?.storageCapacity || null
        };
    }

    return dashboard;
};

/* ==========================================
   Farmer Dashboard
========================================== */

const getFarmerDashboard = async (
    userId,
    query = {}
) => {

    return getSellerDashboard(
        userId,
        "farmer",
        query
    );
};

/* ==========================================
   FPO Dashboard
========================================== */

const getFpoDashboard = async (
    userId,
    query = {}
) => {

    return getSellerDashboard(
        userId,
        "fpo",
        query
    );
};

/* ==========================================
   Buyer Dashboard
========================================== */

const getBuyerDashboard = async (
    userId,
    query = {}
) => {

    const user = await verifyAccount(
        userId,
        ["buyer"]
    );

    const period = getReportingPeriod(query);

    const filter = {

        buyer: toObjectId(userId)
    };

    const [

        profile,

        orders,

        offers,

        deliveries,

        lifetimePayments,

        periodPayments,

        paymentTrend,

        recentOrders,

        notifications

    ] = await Promise.all([

        Buyer.findOne({
            user: userId
        }).lean(),

        getOrderStats(filter),

        getOfferStats(filter),

        getDeliveryStats(filter),

        getPaymentTotals(filter),

        getPaymentTotals(filter, period),

        getPaymentTrend(filter, period),

        getRecentOrders(filter),

        getNotificationSummary(userId)
    ]);

    return {

        user,

        period,

        profile:
            getProfileSummary(profile),

        buyer: {

            buyerId:
                profile?.buyerId || null,

            buyerType:
                profile?.buyerType || null,

            businessName:
                profile?.businessName || null
        },

        orders,

        offers,

        deliveries,

        expenses: {

            lifetimePayments,

            periodPayments,

            paymentTrend
        },

        recentOrders,

        notifications
    };
};

/* ==========================================
   Get User Registration Trend
========================================== */

const getRegistrationTrend = async (period) => {

    const records = await User.aggregate([

        {
            $match: {

                deletedAt: null,

                createdAt: {

                    $gte: period.from,

                    $lte: period.to
                }
            }
        },

        {
            $group: {

                _id: {

                    date: {
                        $dateToString: {

                            format: "%Y-%m-%d",

                            date: "$createdAt",

                            timezone: "Asia/Kolkata"
                        }
                    },

                    role: "$role"
                },

                count: { $sum: 1 }
            }
        },

        {
            $sort: {
                "_id.date": 1
            }
        }
    ]);

    return records.map(item => ({

        date: item._id.date,

        role: item._id.role,

        count: item.count
    }));
};

/* ==========================================
   Admin Dashboard
========================================== */

const getAdminDashboard = async (
    adminId,
    query = {}
) => {

    const user = await verifyAccount(
        adminId,
        ["admin"]
    );

    const period = getReportingPeriod(query);

    const [

        overview,

        orders,

        deliveries,

        lifetimePayments,

        periodPayments,

        paymentTrend,

        registrationTrend,

        recentOrders,

        pendingReviews,

        securityAlerts,

        recentSecurityEvents,

        notifications

    ] = await Promise.all([

        AdminService.getAdminOverview(adminId),

        getOrderStats({}),

        getDeliveryStats({}),

        getPaymentTotals({}),

        getPaymentTotals({}, period),

        getPaymentTrend({}, period),

        getRegistrationTrend(period),

        getRecentOrders({}),

        Review.countDocuments({

            status: "pending",

            deletedAt: null
        }),

        AuditLog.countDocuments({

            severity: {
                $in: ["high", "critical"]
            },

            createdAt: {

                $gte: period.from,

                $lte: period.to
            }
        }),

        AuditLog.find({

            severity: {
                $in: ["high", "critical"]
            },

            createdAt: {

                $gte: period.from,

                $lte: period.to
            }
        })
            .select(
                "action resource status severity createdAt"
            )
            .sort({
                createdAt: -1,
                _id: -1
            })
            .limit(5)
            .lean(),

        getNotificationSummary(adminId)
    ]);

    return {

        user,

        period,

        overview,

        orders,

        deliveries,

        marketplacePayments: {

            lifetimePayments,

            periodPayments,

            paymentTrend
        },

        registrationTrend,

        recentOrders,

        moderation: {

            pendingReviews,

            pendingListings:
                overview.marketplace.pendingListings,

            pendingVerifications:
                overview.pendingVerifications.total
        },

        security: {

            alerts: securityAlerts,

            recentEvents:
                recentSecurityEvents
        },

        notifications
    };
};

/* ==========================================
   Automatic Role-Based Dashboard
========================================== */

const getDashboard = async (
    userId,
    query = {}
) => {

    const user = await verifyAccount(
        userId,
        ["farmer", "buyer", "fpo", "admin"]
    );

    switch (user.role) {

        case "farmer":

            return getFarmerDashboard(
                userId,
                query
            );

        case "buyer":

            return getBuyerDashboard(
                userId,
                query
            );

        case "fpo":

            return getFpoDashboard(
                userId,
                query
            );

        case "admin":

            return getAdminDashboard(
                userId,
                query
            );

        default:

            throw new ApiError(
                403,
                "Dashboard unavailable"
            );
    }
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    getDashboard,

    getFarmerDashboard,

    getBuyerDashboard,

    getFpoDashboard,

    getAdminDashboard
};
