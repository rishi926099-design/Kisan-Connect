const { body, query } = require("express-validator");

const {
    validateObjectId,
    paginationValidator,
    sortValidator
} = require("../common/common.validator");

/* ==========================================
   Constants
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

const USER_ROLES = [
    "farmer",
    "buyer",
    "fpo",
    "admin"
];

/* ==========================================
   Get Notifications
========================================== */

const getNotificationsValidator = [

    ...paginationValidator,

    ...sortValidator([
        "createdAt",
        "updatedAt"
    ]),

    query("type")
        .optional()
        .isString()
        .bail()
        .isIn(NOTIFICATION_TYPES)
        .withMessage("Invalid notification type"),

    query("priority")
        .optional()
        .isString()
        .bail()
        .isIn(PRIORITIES)
        .withMessage("Invalid notification priority"),

    query("isRead")
        .optional()
        .isString()
        .bail()
        .isIn(["true", "false"])
        .bail()
        .toBoolean(true),

    query("isArchived")
        .optional()
        .isString()
        .bail()
        .isIn(["true", "false"])
        .bail()
        .toBoolean(true)
];

/* ==========================================
   Get Notification By ID
========================================== */

const getNotificationByIdValidator = [

    validateObjectId("id")
];

/* ==========================================
   Mark Notification As Read
========================================== */

const markAsReadValidator = [

    validateObjectId("id")
];

/* ==========================================
   Mark Notification As Unread
========================================== */

const markAsUnreadValidator = [

    validateObjectId("id")
];

/* ==========================================
   Bulk Notification Validation
========================================== */

const notificationIdsValidator = () => [

    body("notificationIds")
        .isArray({ min: 1, max: 100 })
        .withMessage(
            "Provide between 1 and 100 notification IDs"
        )
        .bail()
        .custom(ids => {

            const normalizedIds = ids.map(id =>
                String(id).toLowerCase()
            );

            if (
                new Set(normalizedIds).size !== ids.length
            ) {
                throw new Error(
                    "Duplicate notification IDs are not allowed"
                );
            }

            return true;
        }),

    body("notificationIds.*")
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid notification ID")
];

/* ==========================================
   Bulk Mark As Read
========================================== */

const bulkMarkAsReadValidator = [

    ...notificationIdsValidator()
];

/* ==========================================
   Mark All Notifications As Read
========================================== */

const markAllAsReadValidator = [];

/* ==========================================
   Archive Notification
========================================== */

const archiveNotificationValidator = [

    validateObjectId("id")
];

/* ==========================================
   Restore Notification
========================================== */

const restoreNotificationValidator = [

    validateObjectId("id")
];

/* ==========================================
   Bulk Archive Notifications
========================================== */

const bulkArchiveValidator = [

    ...notificationIdsValidator()
];

/* ==========================================
   Delete Notification
========================================== */

const deleteNotificationValidator = [

    validateObjectId("id")
];

/* ==========================================
   Bulk Delete Notifications
========================================== */

const bulkDeleteValidator = [

    ...notificationIdsValidator()
];

/* ==========================================
   Get Unread Notification Count
========================================== */

const getUnreadCountValidator = [];

/* ==========================================
   Create Announcement - Admin
========================================== */

const createAnnouncementValidator = [

    body("title")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 3, max: 150 })
        .withMessage("Invalid announcement title"),

    body("message")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 5, max: 2000 })
        .withMessage("Invalid announcement message"),

    body("priority")
        .optional()
        .isString()
        .bail()
        .isIn(PRIORITIES)
        .withMessage("Invalid priority"),

    /* Target Audience */

    body("targetRoles")
        .isArray({ min: 1, max: 4 })
        .withMessage("Select at least one target role")
        .bail()
        .custom(roles =>
            new Set(roles).size === roles.length
        )
        .withMessage("Duplicate roles are not allowed"),

    body("targetRoles.*")
        .isString()
        .bail()
        .isIn(USER_ROLES)
        .withMessage("Invalid target role"),

    /* Notification Channels */

    body("channels")
        .optional()
        .isArray({ min: 1, max: 4 })
        .withMessage("Invalid notification channels")
        .bail()
        .custom(channels =>
            new Set(channels).size === channels.length
        )
        .withMessage("Duplicate channels are not allowed"),

    body("channels.*")
        .isString()
        .bail()
        .isIn(CHANNELS)
        .withMessage("Invalid notification channel"),

    /* Internal Action URL */

    body("actionUrl")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 500 })
        .bail()
        .matches(/^\/(?!\/)[a-zA-Z0-9/_-]*$/)
        .withMessage("Only internal action URLs are allowed"),

    /* Expiration */

    body("expiresAt")
        .optional()
        .isString()
        .bail()
        .isISO8601({ strict: true })
        .withMessage("Invalid expiration date")
        .bail()
        .custom(value => {

            if (new Date(value).getTime() <= Date.now()) {
                throw new Error(
                    "Expiration date must be in the future"
                );
            }

            return true;
        })
        .bail()
        .toDate()
];

/* ==========================================
   Get All Notifications - Admin
========================================== */

const getAllNotificationsValidator = [

    ...getNotificationsValidator,

    query("recipient")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid recipient ID"),

    query("sender")
        .optional()
        .isString()
        .bail()
        .isMongoId()
        .withMessage("Invalid sender ID")
];

/* ==========================================
   Exports
========================================== */

module.exports = {
    getNotificationsValidator,
    getNotificationByIdValidator,
    markAsReadValidator,
    markAsUnreadValidator,
    bulkMarkAsReadValidator,
    markAllAsReadValidator,
    archiveNotificationValidator,
    restoreNotificationValidator,
    bulkArchiveValidator,
    deleteNotificationValidator,
    bulkDeleteValidator,
    getUnreadCountValidator,
    createAnnouncementValidator,
    getAllNotificationsValidator
};