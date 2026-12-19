const mongoose = require("mongoose");

const Delivery = require("../../models/logistics/delivery.model");
const Order = require("../../models/orders/order.model");
const OrderItem = require("../../models/orders/orderItem.model");
const Listing = require("../../models/marketplace/listing.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Account
========================================== */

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
   Calculate Shipment Weight
========================================== */

const calculateShipmentWeight = (items) => {

    const conversion = {
        kg: 1,
        quintal: 100,
        tonne: 1000
    };

    let weight = 0;

    for (const item of items) {

        if (
            !Object.hasOwn(conversion, item.unit) ||
            !Number.isFinite(item.quantity) ||
            item.quantity <= 0
        ) {
            throw new ApiError(
                409,
                "Invalid shipment quantity"
            );
        }

        weight += item.quantity * conversion[item.unit];
    }

    weight = Number(weight.toFixed(3));

    if (!Number.isFinite(weight) || weight <= 0) {

        throw new ApiError(
            400,
            "Invalid shipment weight"
        );
    }

    return weight;
};

/* ==========================================
   Create Delivery
========================================== */

const createDelivery = async (
    sellerId,
    orderId,
    data
) => {

    validateId(orderId);

    return withTransaction(async (session) => {

        await verifyAccount(
            sellerId,
            ["farmer", "fpo"],
            session
        );

        const order = await Order.findOne({
            _id: orderId,
            seller: sellerId,
            orderStatus: {
                $in: ["confirmed", "processing"]
            },
            $or: [
                { paymentStatus: "paid" },
                {
                    paymentMethod: "cod",
                    paymentStatus: "pending"
                }
            ]
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Order is not eligible for delivery"
            );
        }

        const existing = await Delivery.exists({
            order: orderId
        }).session(session);

        if (existing) {

            throw new ApiError(
                409,
                "Delivery already exists"
            );
        }

        const items = await OrderItem.find({
            order: orderId
        }).session(session);

        if (!items.length) {

            throw new ApiError(
                409,
                "Order items not found"
            );
        }

        const listing = await Listing.findById(
            items[0].listing
        ).session(session);

        if (!listing) {

            throw new ApiError(
                404,
                "Listing not found"
            );
        }

        const pickupAddress = {

            addressLine: data.pickupAddress?.addressLine,

            district: data.pickupAddress?.district,

            state: data.pickupAddress?.state,

            pincode: data.pickupAddress?.pincode
        };

        if (
            !pickupAddress.addressLine ||
            !pickupAddress.district ||
            !pickupAddress.state
        ) {

            throw new ApiError(
                400,
                "Complete pickup address required"
            );
        }

        const shipmentWeight =
            calculateShipmentWeight(items);

        // Serialize delivery creation with order changes.

        const locked = await Order.updateOne(
            {
                _id: order._id,
                orderStatus: order.orderStatus,
                paymentStatus: order.paymentStatus
            },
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

            throw new ApiError(
                409,
                "Order has changed"
            );
        }

        try {

            const [delivery] = await Delivery.create(
                [{
                    order: order._id,

                    buyer: order.buyer,

                    seller: order.seller,

                    deliveryMethod:
                        order.deliveryMethod,

                    pickupAddress,

                    deliveryAddress:
                        order.deliveryMethod === "self_pickup"
                            ? undefined
                            : order.deliveryAddress,

                    shipmentWeight,

                    weightUnit: "kg",

                    deliveryCharge:
                        order.deliveryCharge,

                    currency: "INR",

                    status: "pending",

                    estimatedPickupDate:
                        data.estimatedPickupDate,

                    estimatedDeliveryDate:
                        data.estimatedDeliveryDate,

                    deliveryInstructions:
                        data.deliveryInstructions,

                    trackingHistory: [{
                        status: "pending",
                        remarks: "Delivery created",
                        updatedBy: sellerId,
                        timestamp: new Date()
                    }]
                }],
                { session }
            );

            return delivery;

        } catch (error) {

            if (error.code === 11000) {

                throw new ApiError(
                    409,
                    "Delivery already exists"
                );
            }

            throw error;
        }
    });
};

/* ==========================================
   Assign Logistics Provider
========================================== */

const assignDelivery = async (
    adminId,
    deliveryId,
    data
) => {

    validateId(deliveryId);

    return withTransaction(async (session) => {

        await verifyAccount(
            adminId,
            ["admin"],
            session
        );

        const delivery = await Delivery.findOne({
            _id: deliveryId,
            status: "pending",
            deliveryMethod: {
                $in: [
                    "seller_delivery",
                    "third_party_delivery"
                ]
            }
        }).session(session);

        if (!delivery) {

            throw new ApiError(
                409,
                "Delivery cannot be assigned"
            );
        }

        const order = await Order.findOne({
            _id: delivery.order,
            orderStatus: {
                $in: ["confirmed", "processing"]
            }
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Order is not eligible for assignment"
            );
        }

        if (!data.logisticsProvider?.name) {

            throw new ApiError(
                400,
                "Logistics provider name required"
            );
        }

        delivery.logisticsProvider = {

            name: data.logisticsProvider.name,

            trackingNumber:
                data.logisticsProvider.trackingNumber,

            trackingUrl:
                data.logisticsProvider.trackingUrl,

            contactNumber:
                data.logisticsProvider.contactNumber
        };

        if (data.driverDetails) {

            delivery.driverDetails = {

                name: data.driverDetails.name,

                phone: data.driverDetails.phone,

                vehicleNumber:
                    data.driverDetails.vehicleNumber,

                vehicleType:
                    data.driverDetails.vehicleType
            };
        }

        delivery.status = "assigned";

        delivery.trackingHistory.push({
            status: "assigned",
            remarks: "Logistics provider assigned",
            updatedBy: adminId,
            timestamp: new Date()
        });

        await delivery.save({ session });

        return delivery;
    });
};

/* ==========================================
   Update Delivery Status
========================================== */

const updateDeliveryStatus = async (
    userId,
    deliveryId,
    data
) => {

    validateId(deliveryId);

    const nextStatus = data.status;

    const transitions = {

        ready_for_pickup: [
            "pending",
            "assigned"
        ],

        picked_up: [
            "ready_for_pickup"
        ],

        in_transit: [
            "picked_up"
        ],

        out_for_delivery: [
            "in_transit"
        ],

        failed: [
            "picked_up",
            "in_transit",
            "out_for_delivery"
        ]
    };

    if (!Object.hasOwn(transitions, nextStatus)) {

        throw new ApiError(
            400,
            "Invalid delivery status"
        );
    }

    return withTransaction(async (session) => {

        const user = await verifyAccount(
            userId,
            ["farmer", "fpo", "admin"],
            session
        );

        const filter = {

            _id: deliveryId,

            status: {
                $in: transitions[nextStatus]
            }
        };

        if (user.role !== "admin") {

            filter.seller = userId;
        }

        const delivery = await Delivery.findOne(
            filter
        ).session(session);

        if (!delivery) {

            throw new ApiError(
                409,
                "Delivery status cannot be changed"
            );
        }

        if (
            delivery.deliveryMethod === "self_pickup" &&
            nextStatus !== "ready_for_pickup"
        ) {

            throw new ApiError(
                400,
                "Self pickup requires buyer confirmation"
            );
        }

        if (
            delivery.deliveryMethod ===
                "third_party_delivery" &&
            nextStatus !== "ready_for_pickup" &&
            user.role !== "admin"
        ) {

            throw new ApiError(
                403,
                "Admin verification required"
            );
        }

        const order = await Order.findOne({
            _id: delivery.order,
            orderStatus: {
                $in: [
                    "processing",
                    "ready_for_pickup",
                    "shipped",
                    "in_transit"
                ]
            }
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Order is not eligible"
            );
        }

        const now = new Date();

        delivery.status = nextStatus;

        if (nextStatus === "ready_for_pickup") {

            if (
                order.orderStatus !== "processing" &&
                order.orderStatus !== "ready_for_pickup"
            ) {

                throw new ApiError(
                    409,
                    "Order is not ready for pickup"
                );
            }

            order.orderStatus = "ready_for_pickup";
        }

        if (nextStatus === "picked_up") {

            if (order.orderStatus !== "ready_for_pickup") {

                throw new ApiError(
                    409,
                    "Order is not ready for shipment"
                );
            }

            delivery.pickedUpAt = now;

            order.orderStatus = "shipped";

            order.shippedAt = now;
        }

        if (
            ["in_transit", "out_for_delivery"]
                .includes(nextStatus)
        ) {

            if (
                !["shipped", "in_transit"]
                    .includes(order.orderStatus)
            ) {

                throw new ApiError(
                    409,
                    "Invalid shipment state"
                );
            }

            order.orderStatus = "in_transit";
        }

        if (nextStatus === "failed") {

            if (
                typeof data.failureReason !== "string" ||
                !data.failureReason.trim()
            ) {

                throw new ApiError(
                    400,
                    "Failure reason required"
                );
            }

            delivery.failureReason =
                data.failureReason.trim();

            order.orderStatus = "disputed";
        }

        delivery.trackingHistory.push({

            status: nextStatus,

            location: data.location,

            remarks: data.remarks,

            updatedBy: userId,

            timestamp: now
        });

        await order.save({ session });

        await delivery.save({ session });

        return delivery;
    });
};

/* ==========================================
   Confirm Delivery - Buyer Only
========================================== */

const confirmDelivery = async (
    buyerId,
    deliveryId
) => {

    validateId(deliveryId);

    return withTransaction(async (session) => {

        const buyer = await verifyAccount(
            buyerId,
            ["buyer"],
            session
        );

        const delivery = await Delivery.findOne({
            _id: deliveryId,
            buyer: buyerId,
            status: {
                $in: [
                    "ready_for_pickup",
                    "out_for_delivery"
                ]
            }
        }).session(session);

        if (!delivery) {

            throw new ApiError(
                409,
                "Delivery cannot be confirmed"
            );
        }

        const isSelfPickup =
            delivery.deliveryMethod === "self_pickup";

        const requiredStatus = isSelfPickup
            ? "ready_for_pickup"
            : "out_for_delivery";

        if (delivery.status !== requiredStatus) {

            throw new ApiError(
                409,
                "Invalid delivery confirmation state"
            );
        }

        const order = await Order.findOne({
            _id: delivery.order,
            buyer: buyerId,
            paymentStatus: "paid",
            orderStatus: isSelfPickup
                ? "ready_for_pickup"
                : "in_transit"
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Payment or order verification required"
            );
        }

        const now = new Date();

        delivery.status = "delivered";

        delivery.deliveredAt = now;

        if (isSelfPickup) {

            delivery.pickedUpAt = now;
        }

        delivery.proofOfDelivery = {

            receivedBy: buyer.fullName,

            isVerified: true,

            verifiedAt: now
        };

        delivery.trackingHistory.push({

            status: "delivered",

            remarks: isSelfPickup
                ? "Pickup confirmed by buyer"
                : "Delivery confirmed by buyer",

            updatedBy: buyerId,

            timestamp: now
        });

        order.orderStatus = "delivered";

        order.deliveredAt = now;

        await order.save({ session });

        await delivery.save({ session });

        return delivery;
    });
};

/* ==========================================
   Verify Delivery Access
========================================== */

const verifyDeliveryAccess = async (
    userId,
    deliveryId
) => {

    validateId(deliveryId);

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const filter = {
        _id: deliveryId
    };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const delivery = await Delivery.findOne(filter);

    if (!delivery) {

        throw new ApiError(
            404,
            "Delivery not found"
        );
    }

    return delivery;
};

/* ==========================================
   Get Delivery By ID
========================================== */

const getDeliveryById = async (
    userId,
    deliveryId
) => {

    const delivery = await verifyDeliveryAccess(
        userId,
        deliveryId
    );

    await delivery.populate(
        "order",
        "orderNumber orderStatus paymentStatus"
    );

    return delivery;
};

/* ==========================================
   Get Delivery By Order
========================================== */

const getDeliveryByOrder = async (
    userId,
    orderId
) => {

    validateId(orderId);

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const filter = {
        order: orderId
    };

    if (user.role !== "admin") {

        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const delivery = await Delivery.findOne(filter);

    if (!delivery) {

        throw new ApiError(
            404,
            "Delivery not found"
        );
    }

    return delivery;
};

/* ==========================================
   Get My Deliveries
========================================== */

const getMyDeliveries = async (
    userId,
    query = {}
) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    const { page, limit, skip } =
        getPagination(query);

    const filter = {};

    if (user.role === "buyer") {

        filter.buyer = userId;

    } else if (user.role !== "admin") {

        filter.seller = userId;
    }

    const statuses = [

        "pending",
        "assigned",
        "ready_for_pickup",
        "picked_up",
        "in_transit",
        "out_for_delivery",
        "delivered",
        "failed",
        "cancelled",
        "returned"
    ];

    if (query.status !== undefined) {

        if (!statuses.includes(query.status)) {

            throw new ApiError(
                400,
                "Invalid delivery status"
            );
        }

        filter.status = query.status;
    }

    const [deliveries, total] = await Promise.all([

        Delivery.find(filter)
            .select("-trackingHistory")
            .populate(
                "order",
                "orderNumber orderStatus paymentStatus"
            )
            .sort({
                createdAt: -1,
                _id: -1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Delivery.countDocuments(filter)
    ]);

    return {

        deliveries,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Tracking History
========================================== */

const getTrackingHistory = async (
    userId,
    deliveryId
) => {

    const delivery = await verifyDeliveryAccess(
        userId,
        deliveryId
    );

    return {

        deliveryId: delivery._id,

        deliveryNumber: delivery.deliveryNumber,

        currentStatus: delivery.status,

        deliveryMethod: delivery.deliveryMethod,

        estimatedDeliveryDate:
            delivery.estimatedDeliveryDate,

        trackingHistory:
            delivery.trackingHistory
    };
};

/* ==========================================
   Cancel Delivery
   Only After Order Cancellation
========================================== */

const cancelDelivery = async (
    userId,
    deliveryId,
    reason
) => {

    validateId(deliveryId);

    if (
        typeof reason !== "string" ||
        !reason.trim()
    ) {

        throw new ApiError(
            400,
            "Cancellation reason required"
        );
    }

    return withTransaction(async (session) => {

        const user = await verifyAccount(
            userId,
            ["farmer", "fpo", "admin"],
            session
        );

        const filter = {

            _id: deliveryId,

            status: {
                $in: [
                    "pending",
                    "assigned",
                    "ready_for_pickup"
                ]
            }
        };

        if (user.role !== "admin") {

            filter.seller = userId;
        }

        const delivery = await Delivery.findOne(
            filter
        ).session(session);

        if (!delivery) {

            throw new ApiError(
                409,
                "Delivery cannot be cancelled"
            );
        }

        const order = await Order.exists({
            _id: delivery.order,
            orderStatus: "cancelled"
        }).session(session);

        if (!order) {

            throw new ApiError(
                409,
                "Cancel the order first"
            );
        }

        delivery.status = "cancelled";

        delivery.cancellationReason = reason.trim();

        delivery.trackingHistory.push({

            status: "cancelled",

            remarks: reason.trim(),

            updatedBy: userId,

            timestamp: new Date()
        });

        await delivery.save({ session });

        return delivery;
    });
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    createDelivery,

    assignDelivery,

    updateDeliveryStatus,

    confirmDelivery,

    getDeliveryById,

    getDeliveryByOrder,

    getMyDeliveries,

    getTrackingHistory,

    cancelDelivery
};
