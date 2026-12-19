const mongoose = require("mongoose");

const Order = require("../../models/orders/order.model");
const OrderItem = require("../../models/orders/orderItem.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

const {
    paiseToRupees
} = require("../../utils/calculateAmount");

/* ==========================================
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Active Account
========================================== */

const verifyAccount = async (userId) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        role: {
            $in: ["buyer", "farmer", "fpo", "admin"]
        },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });

    if (!user) {
        throw new ApiError(403, "Access denied");
    }

    return user;
};

/* ==========================================
   Verify Order Access
========================================== */

const verifyOrderAccess = async (
    userId,
    orderId
) => {

    validateId(orderId);

    const user = await verifyAccount(userId);

    const filter = {
        _id: orderId
    };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const order = await Order.findOne(filter);

    if (!order) {
        throw new ApiError(404, "Order not found");
    }

    return order;
};

/* ==========================================
   Format Order Item
========================================== */

const formatOrderItem = (item) => {

    const data = typeof item.toObject === "function"
        ? item.toObject()
        : { ...item };

    return {

        ...data,

        amountInRupees: {

            originalPricePerUnit: paiseToRupees(
                data.originalPricePerUnit
            ),

            pricePerUnit: paiseToRupees(
                data.pricePerUnit
            ),

            subtotal: paiseToRupees(
                data.subtotal
            ),

            discountAmount: paiseToRupees(
                data.discountAmount
            ),

            totalAmount: paiseToRupees(
                data.totalAmount
            )
        }
    };
};

/* ==========================================
   Get All Items of an Order
========================================== */

const getOrderItems = async (
    userId,
    orderId,
    query = {}
) => {

    await verifyOrderAccess(userId, orderId);

    const { page, limit, skip } = getPagination(query);

    const filter = {
        order: orderId
    };

    const [items, total] = await Promise.all([

        OrderItem.find(filter)
            .sort({
                createdAt: 1,
                _id: 1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        OrderItem.countDocuments(filter)
    ]);

    return {

        items: items.map(formatOrderItem),

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Single Order Item
========================================== */

const getOrderItemById = async (
    userId,
    orderId,
    itemId
) => {

    validateId(itemId);

    await verifyOrderAccess(userId, orderId);

    const item = await OrderItem.findOne({
        _id: itemId,
        order: orderId
    });

    if (!item) {

        throw new ApiError(
            404,
            "Order item not found"
        );
    }

    return formatOrderItem(item);
};

/* ==========================================
   Get Order Item Summary
========================================== */

const getOrderItemSummary = async (
    userId,
    orderId
) => {

    const order = await verifyOrderAccess(
        userId,
        orderId
    );

    const items = await OrderItem.find({
        order: orderId
    }).lean();

    if (!items.length) {

        throw new ApiError(
            409,
            "Order items are missing"
        );
    }

    let subtotal = 0;
    let discountAmount = 0;
    let totalAmount = 0;

    const quantityByUnit = {
        kg: 0,
        quintal: 0,
        tonne: 0
    };

    for (const item of items) {

        subtotal += item.subtotal;

        discountAmount += item.discountAmount;

        totalAmount += item.totalAmount;

        if (
            !Number.isSafeInteger(subtotal) ||
            !Number.isSafeInteger(discountAmount) ||
            !Number.isSafeInteger(totalAmount)
        ) {

            throw new ApiError(
                409,
                "Invalid order item amounts"
            );
        }

        if (!Object.hasOwn(quantityByUnit, item.unit)) {

            throw new ApiError(
                409,
                "Invalid order item unit"
            );
        }

        quantityByUnit[item.unit] = Number(
            (
                quantityByUnit[item.unit] +
                item.quantity
            ).toFixed(3)
        );
    }

    return {

        orderId: order._id,

        orderNumber: order.orderNumber,

        totalItems: items.length,

        quantityByUnit,

        subtotal,

        discountAmount,

        totalAmount,

        currency: "INR",

        amountInRupees: {

            subtotal: paiseToRupees(subtotal),

            discountAmount: paiseToRupees(
                discountAmount
            ),

            totalAmount: paiseToRupees(
                totalAmount
            )
        }
    };
};

/* ==========================================
   Get Listing Sales History
========================================== */

const getListingOrderItems = async (
    userId,
    listingId,
    query = {}
) => {

    validateId(listingId);

    const user = await verifyAccount(userId);

    if (!["farmer", "fpo", "admin"].includes(user.role)) {

        throw new ApiError(
            403,
            "Seller or admin access required"
        );
    }

    const { page, limit, skip } = getPagination(query);

    const orderFilter = {
        "orderInfo.orderStatus": "completed",
        "orderInfo.paymentStatus": "paid"
    };

    if (user.role !== "admin") {

        orderFilter["orderInfo.seller"] = user._id;
    }

    const pipeline = [

        {
            $match: {
                listing: new mongoose.Types.ObjectId(
                    listingId
                )
            }
        },

        {
            $lookup: {

                from: Order.collection.name,

                localField: "order",

                foreignField: "_id",

                as: "orderInfo"
            }
        },

        {
            $unwind: "$orderInfo"
        },

        {
            $match: orderFilter
        },

        {
            $project: {

                order: 1,

                listing: 1,

                productSnapshot: 1,

                quantity: 1,

                unit: 1,

                originalPricePerUnit: 1,

                pricePerUnit: 1,

                subtotal: 1,

                discountAmount: 1,

                totalAmount: 1,

                currency: 1,

                createdAt: 1,

                orderNumber: "$orderInfo.orderNumber",

                orderStatus: "$orderInfo.orderStatus",

                completedAt: "$orderInfo.completedAt"
            }
        },

        {
            $facet: {

                items: [

                    {
                        $sort: {
                            completedAt: -1,
                            _id: -1
                        }
                    },

                    { $skip: skip },

                    { $limit: limit }
                ],

                count: [
                    { $count: "total" }
                ]
            }
        }
    ];

    const [result] = await OrderItem.aggregate(
        pipeline
    );

    return {

        items: (result?.items || []).map(
            formatOrderItem
        ),

        pagination: getPaginationMeta(
            result?.count?.[0]?.total || 0,
            page,
            limit
        )
    };
};

/* ==========================================
   Verify Order Amount Integrity
========================================== */

const verifyOrderItemAmounts = async (
    userId,
    orderId
) => {

    const order = await verifyOrderAccess(
        userId,
        orderId
    );

    const summary = await getOrderItemSummary(
        userId,
        orderId
    );

    const expectedTotal =

        summary.totalAmount +

        order.deliveryCharge +

        order.platformFee +

        order.taxAmount -

        order.discountAmount;

    const isValid =

        Number.isSafeInteger(expectedTotal) &&

        summary.subtotal === order.subtotal &&

        summary.discountAmount === 0 &&

        expectedTotal === order.totalAmount;

    return {

        orderId: order._id,

        orderNumber: order.orderNumber,

        isValid,

        itemSubtotal: summary.subtotal,

        itemDiscountAmount: summary.discountAmount,

        orderSubtotal: order.subtotal,

        expectedTotal,

        actualTotal: order.totalAmount,

        currency: "INR",

        message: isValid

            ? "Order amounts are consistent"

            : "Order amount mismatch detected"
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    getOrderItems,

    getOrderItemById,

    getOrderItemSummary,

    getListingOrderItems,

    verifyOrderItemAmounts
};
