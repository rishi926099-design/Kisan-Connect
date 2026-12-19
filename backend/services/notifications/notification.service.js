const mongoose = require("mongoose");

const Notification = require(
    "../../models/notifications/notification.model"
);

const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Notification Constants
========================================== */

const NOTIFICATION_TYPES = [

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
];

const PRIORITIES = [
    "low",
    "normal",
    "high",
    "urgent"
];

const CHANNELS = [
    "in_app",
    "email",
    "sms",
    "push"
];

const REFERENCE_MODELS = [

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
   Verify Active Account
========================================== */

const verifyAccount = async (
    userId,
    session = null
) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!user) {

        throw new ApiError(
            403,
            "Access denied"
        );
    }

    return user;
};

/* ==========================================
   Verify Admin
========================================== */

const verifyAdmin = async (adminId) => {

    const user = await verifyAccount(adminId);

    if (user.role !== "admin") {

        throw new ApiError(
            403,
            "Admin access required"
        );
    }

    return user;
};

/* ==========================================
   Validate Notification Data
========================================== */

const validateNotificationData = (data) => {

    if (
        typeof data.title !== "string" ||
        !data.title.trim()
    ) {

        throw new ApiError(
            400,
            "Notification title required"
        );
    }

    if (
        typeof data.message !== "string" ||
        !data.message.trim()
    ) {

        throw new ApiError(
            400,
            "Notification message required"
        );
    }

    if (!NOTIFICATION_TYPES.includes(data.type)) {

        throw new ApiError(
            400,
            "Invalid notification type"
        );
    }

    const priority = data.priority || "normal";

    if (!PRIORITIES.includes(priority)) {

        throw new ApiError(
            400,
            "Invalid notification priority"
        );
    }

    const channels = data.channels || ["in_app"];

    if (
        !Array.isArray(channels) ||
        !channels.length ||
        channels.some(
            channel => !CHANNELS.includes(channel)
        )
    ) {

        throw new ApiError(
            400,
            "Invalid notification channels"
        );
    }

    if (
        Boolean(data.referenceModel) !==
        Boolean(data.referenceId)
    ) {

        throw new ApiError(
            400,
            "Reference model and ID must be provided together"
        );
    }

    if (data.referenceModel) {

        if (
            !REFERENCE_MODELS.includes(
                data.referenceModel
            )
        ) {

            throw new ApiError(
                400,
                "Invalid reference model"
            );
        }

        validateId(data.referenceId);
    }

    if (data.actionUrl !== undefined &&
        data.actionUrl !== null) {

        if (
            typeof data.actionUrl !== "string" ||
            !/^\/(?!\/)[a-zA-Z0-9/_?=&.%#-]*$/
                .test(data.actionUrl) ||
            /%(?:2f|5c|0d|0a)/i.test(data.actionUrl)
        ) {

            throw new ApiError(
                400,
                "Invalid notification action URL"
            );
        }
    }

    let expiresAt = null;

    if (data.expiresAt) {

        expiresAt = new Date(data.expiresAt);

        if (
            Number.isNaN(expiresAt.getTime()) ||
            expiresAt <= new Date()
        ) {

            throw new ApiError(
                400,
                "Invalid notification expiry"
            );
        }
    }

    return {

        title: data.title.trim(),

        message: data.message.trim(),

        type: data.type,

        priority,

        channels: [...new Set(channels)],

        referenceModel:
            data.referenceModel || null,

        referenceId:
            data.referenceId || null,

        actionUrl:
            data.actionUrl || null,

        expiresAt
    };
};

/* ==========================================
   Active Notification Filter
========================================== */

const getActiveFilter = (userId) => ({

    recipient: userId,

    deletedAt: null,

    $or: [

        { expiresAt: null },

        {
            expiresAt: {
                $gt: new Date()
            }
        }
    ]
});

/* ==========================================
   Create Notification
   Internal Service Only
========================================== */

const createNotification = async (
    data,
    session = null
) => {

    validateId(data.recipient);

    const fields = validateNotificationData(data);

    await verifyAccount(
        data.recipient,
        session
    );

    if (data.sender) {

        await verifyAccount(
            data.sender,
            session
        );
    }

    const [notification] =
        await Notification.create(
            [{
                ...fields,

                recipient: data.recipient,

                sender: data.sender || null,

                isRead: false,

                isArchived: false
            }],
            { session }
        );

    return notification;
};

/* ==========================================
   Create Bulk Notifications
   Internal Service Only
========================================== */

const createBulkNotifications = async (
    recipientIds,
    data
) => {

    if (
        !Array.isArray(recipientIds) ||
        !recipientIds.length ||
        recipientIds.length > 500
    ) {

        throw new ApiError(
            400,
            "Provide 1 to 500 recipients"
        );
    }

    for (const id of recipientIds) {

        validateId(id);
    }

    const fields = validateNotificationData(data);

    if (data.sender) {

        await verifyAccount(data.sender);
    }

    const uniqueIds = [
        ...new Set(recipientIds.map(String))
    ];

    const users = await User.find({
        _id: { $in: uniqueIds },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).select("_id").lean();

    if (!users.length) {

        return {
            created: 0,
            skipped: uniqueIds.length
        };
    }

    const documents = users.map(user => ({

        ...fields,

        recipient: user._id,

        sender: data.sender || null,

        isRead: false,

        isArchived: false
    }));

    const session = await mongoose.startSession();

    try {

        await session.withTransaction(async () => {

            await Notification.create(
                documents,
                {
                    session,
                    ordered: true
                }
            );
        });

        return {

            created: documents.length,

            skipped:
                uniqueIds.length - documents.length
        };

    } finally {

        await session.endSession();
    }
};

/* ==========================================
   Get My Notifications
========================================== */

const getMyNotifications = async (
    userId,
    query = {}
) => {

    await verifyAccount(userId);

    const { page, limit, skip } =
        getPagination(query);

    const filter = {

        ...getActiveFilter(userId),

        isArchived:
            query.archived === true ||
            query.archived === "true"
    };

    if (query.isRead !== undefined) {

        if (
            ![true, false, "true", "false"]
                .includes(query.isRead)
        ) {

            throw new ApiError(
                400,
                "Invalid read filter"
            );
        }

        filter.isRead =
            query.isRead === true ||
            query.isRead === "true";
    }

    if (query.type !== undefined) {

        if (
            !NOTIFICATION_TYPES.includes(query.type)
        ) {

            throw new ApiError(
                400,
                "Invalid notification type"
            );
        }

        filter.type = query.type;
    }

    if (query.priority !== undefined) {

        if (!PRIORITIES.includes(query.priority)) {

            throw new ApiError(
                400,
                "Invalid notification priority"
            );
        }

        filter.priority = query.priority;
    }

    const [notifications, total, unreadCount] =
        await Promise.all([

            Notification.find(filter)
                .populate(
                    "sender",
                    "fullName profileImage"
                )
                .sort({
                    createdAt: -1,
                    _id: -1
                })
                .skip(skip)
                .limit(limit)
                .lean(),

            Notification.countDocuments(filter),

            Notification.countDocuments({

                ...getActiveFilter(userId),

                isRead: false,

                isArchived: false
            })
        ]);

    return {

        notifications,

        unreadCount,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Notification By ID
========================================== */

const getNotificationById = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const notification = await Notification.findOne({

        ...getActiveFilter(userId),

        _id: notificationId

    }).populate(
        "sender",
        "fullName profileImage"
    );

    if (!notification) {

        throw new ApiError(
            404,
            "Notification not found"
        );
    }

    return notification;
};

/* ==========================================
   Get Unread Count
========================================== */

const getUnreadCount = async (userId) => {

    await verifyAccount(userId);

    const unreadCount =
        await Notification.countDocuments({

            ...getActiveFilter(userId),

            isRead: false,

            isArchived: false
        });

    return { unreadCount };
};

/* ==========================================
   Mark Notification As Read
========================================== */

const markAsRead = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const notification =
        await Notification.findOneAndUpdate(
            {
                ...getActiveFilter(userId),

                _id: notificationId,

                isRead: false
            },
            {
                $set: {

                    isRead: true,

                    readAt: new Date()
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

    if (notification) {

        return notification;
    }

    return getNotificationById(
        userId,
        notificationId
    );
};

/* ==========================================
   Mark All Notifications As Read
========================================== */

const markAllAsRead = async (userId) => {

    await verifyAccount(userId);

    const result = await Notification.updateMany(
        {
            ...getActiveFilter(userId),

            isRead: false,

            isArchived: false
        },
        {
            $set: {

                isRead: true,

                readAt: new Date()
            }
        },
        {
            runValidators: true
        }
    );

    return {

        message: "Notifications marked as read",

        updatedCount: result.modifiedCount
    };
};

/* ==========================================
   Mark Notification As Unread
========================================== */

const markAsUnread = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const notification =
        await Notification.findOneAndUpdate(
            {
                ...getActiveFilter(userId),

                _id: notificationId,

                isArchived: false
            },
            {
                $set: {

                    isRead: false,

                    readAt: null
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

    if (!notification) {

        throw new ApiError(
            404,
            "Notification not found"
        );
    }

    return notification;
};

/* ==========================================
   Archive Notification
========================================== */

const archiveNotification = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const notification =
        await Notification.findOneAndUpdate(
            {
                ...getActiveFilter(userId),

                _id: notificationId,

                isArchived: false
            },
            {
                $set: {

                    isArchived: true,

                    archivedAt: new Date()
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

    if (notification) {

        return notification;
    }

    return getNotificationById(
        userId,
        notificationId
    );
};

/* ==========================================
   Restore Archived Notification
========================================== */

const restoreNotification = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const notification =
        await Notification.findOneAndUpdate(
            {
                ...getActiveFilter(userId),

                _id: notificationId
            },
            {
                $set: {

                    isArchived: false,

                    archivedAt: null
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

    if (!notification) {

        throw new ApiError(
            404,
            "Notification not found"
        );
    }

    return notification;
};

/* ==========================================
   Delete Notification - Soft Delete
========================================== */

const deleteNotification = async (
    userId,
    notificationId
) => {

    await verifyAccount(userId);

    validateId(notificationId);

    const result = await Notification.updateOne(
        {
            _id: notificationId,

            recipient: userId,

            deletedAt: null
        },
        {
            $set: {

                deletedAt: new Date()
            }
        }
    );

    if (!result.matchedCount) {

        throw new ApiError(
            404,
            "Notification not found"
        );
    }

    return {

        message: "Notification deleted successfully"
    };
};

/* ==========================================
   Delete All Read Notifications
========================================== */

const deleteAllReadNotifications = async (
    userId
) => {

    await verifyAccount(userId);

    const result = await Notification.updateMany(
        {
            recipient: userId,

            isRead: true,

            deletedAt: null
        },
        {
            $set: {

                deletedAt: new Date()
            }
        }
    );

    return {

        message: "Read notifications deleted",

        deletedCount: result.modifiedCount
    };
};

/* ==========================================
   Notification Summary
========================================== */

const getNotificationSummary = async (
    userId
) => {

    await verifyAccount(userId);

    const filter = getActiveFilter(
        new mongoose.Types.ObjectId(String(userId))
    );

    const [result] = await Notification.aggregate([

        {
            $match: filter
        },

        {
            $facet: {

                total: [
                    {
                        $match: {
                            isArchived: false
                        }
                    },
                    { $count: "count" }
                ],

                unread: [
                    {
                        $match: {
                            isRead: false,
                            isArchived: false
                        }
                    },
                    { $count: "count" }
                ],

                archived: [
                    {
                        $match: {
                            isArchived: true
                        }
                    },
                    { $count: "count" }
                ],

                urgent: [
                    {
                        $match: {
                            priority: "urgent",
                            isRead: false,
                            isArchived: false
                        }
                    },
                    { $count: "count" }
                ],

                byType: [
                    {
                        $match: {
                            isArchived: false
                        }
                    },
                    {
                        $group: {
                            _id: "$type",
                            count: { $sum: 1 }
                        }
                    }
                ]
            }
        }
    ]);

    const byType = {};

    for (const item of result?.byType || []) {

        byType[item._id] = item.count;
    }

    return {

        total: result?.total?.[0]?.count || 0,

        unread: result?.unread?.[0]?.count || 0,

        archived: result?.archived?.[0]?.count || 0,

        urgent: result?.urgent?.[0]?.count || 0,

        byType
    };
};

/* ==========================================
   Send Announcement - Admin Only
========================================== */

const sendAnnouncement = async (
    adminId,
    data
) => {

    await verifyAdmin(adminId);

    return createBulkNotifications(
        data.recipientIds,
        {

            sender: adminId,

            title: data.title,

            message: data.message,

            type: "announcement",

            priority: data.priority || "normal",

            channels: ["in_app"],

            actionUrl: data.actionUrl,

            expiresAt: data.expiresAt
        }
    );
};

/* ==========================================
   Cleanup Expired Notifications
   Internal Scheduled Job
========================================== */

const cleanupExpiredNotifications = async () => {

    const result = await Notification.updateMany(
        {
            deletedAt: null,

            expiresAt: {
                $ne: null,
                $lte: new Date()
            }
        },
        {
            $set: {

                deletedAt: new Date()
            }
        }
    );

    return {

        expiredCount: result.modifiedCount
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    createNotification,

    createBulkNotifications,

    getMyNotifications,

    getNotificationById,

    getUnreadCount,

    markAsRead,

    markAllAsRead,

    markAsUnread,

    archiveNotification,

    restoreNotification,

    deleteNotification,

    deleteAllReadNotifications,

    getNotificationSummary,

    sendAnnouncement,

    cleanupExpiredNotifications
};
