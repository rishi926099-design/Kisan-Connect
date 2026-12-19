const mongoose = require("mongoose");

const Order = require("../../models/orders/order.model");
const OrderItem = require("../../models/orders/orderItem.model");
const Listing = require("../../models/marketplace/listing.model");
const ListingImage = require("../../models/marketplace/listingImage.model");
const Offer = require("../../models/marketplace/offer.model");
const Category = require("../../models/marketplace/category.model");
const User = require("../../models/auth/user.model");
const Buyer = require("../../models/profiles/buyer.model");
const Farmer = require("../../models/profiles/farmer.model");
const FPO = require("../../models/profiles/fpo.model");

const ApiError = require("../../utils/ApiError");

const {
    rupeesToPaise,
    calculateSubtotal,
    calculateOrderAmount
} = require("../../utils/calculateAmount");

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

const validateQuantity = (value) => {

    if (
        !["number", "string"].includes(typeof value) ||
        !/^\d+(\.\d{1,3})?$/.test(String(value))
    ) {
        throw new ApiError(400, "Invalid quantity");
    }

    const quantity = Number(value);

    if (
        quantity <= 0 ||
        !Number.isSafeInteger(Math.round(quantity * 1000))
    ) {
        throw new ApiError(400, "Invalid quantity");
    }

    return quantity;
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
   Verify Active Account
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
   Verify Buyer
========================================== */

const verifyBuyer = async (buyerId, session) => {

    await verifyAccount(
        buyerId,
        ["buyer"],
        session
    );

    const profile = await Buyer.exists({
        user: buyerId,
        verificationStatus: "verified"
    }).session(session);

    if (!profile) {
        throw new ApiError(
            403,
            "Verified buyer profile required"
        );
    }
};

/* ==========================================
   Verify Seller
========================================== */

const verifySeller = async (sellerId, session) => {

    const seller = await verifyAccount(
        sellerId,
        ["farmer", "fpo"],
        session
    );

    const Profile = seller.role === "farmer"
        ? Farmer
        : FPO;

    const profile = await Profile.exists({
        user: sellerId,
        verificationStatus: "verified"
    }).session(session);

    if (!profile) {
        throw new ApiError(
            403,
            "Verified seller profile required"
        );
    }

    return seller;
};

/* ==========================================
   Delivery Address
========================================== */

const getDeliveryAddress = (data = {}) => {

    const address = {};

    for (const field of [
        "recipientName",
        "phone",
        "addressLine",
        "city",
        "district",
        "state",
        "pincode"
    ]) {
        if (data[field] !== undefined) {
            address[field] = data[field];
        }
    }

    return address;
};

/* ==========================================
   Create Order
========================================== */

const createOrder = async (buyerId, data) => {

    validateId(buyerId);

    const orderType = data.orderType || "direct";

    if (!["direct", "negotiated"].includes(orderType)) {
        throw new ApiError(400, "Invalid order type");
    }

    const deliveryMethod = data.deliveryMethod;

    if (![
        "self_pickup",
        "seller_delivery",
        "third_party_delivery"
    ].includes(deliveryMethod)) {
        throw new ApiError(400, "Invalid delivery method");
    }

    const paymentMethod = data.paymentMethod;

    if (![
        "upi",
        "card",
        "net_banking",
        "bank_transfer",
        "cod"
    ].includes(paymentMethod)) {
        throw new ApiError(400, "Invalid payment method");
    }

    // Delivery pricing integration is pending.
    if (deliveryMethod !== "self_pickup") {
        throw new ApiError(
            400,
            "Only self pickup is currently supported"
        );
    }

    return withTransaction(async (session) => {

        await verifyBuyer(buyerId, session);

        let offer = null;
        let requestedItems = [];

        /* ======================================
           Negotiated Order
        ====================================== */

        if (orderType === "negotiated") {

            validateId(data.offer);

            offer = await Offer.findOne({
                _id: data.offer,
                buyer: buyerId,
                status: "accepted",
                order: null,
                expiresAt: { $gt: new Date() }
            }).session(session);

            if (!offer) {
                throw new ApiError(
                    409,
                    "Accepted offer not available"
                );
            }

            requestedItems = [{
                listing: offer.listing,
                quantity: offer.quantity
            }];

        } else {

            if (
                !Array.isArray(data.items) ||
                !data.items.length ||
                data.items.length > 20
            ) {
                throw new ApiError(
                    400,
                    "Order must contain 1 to 20 items"
                );
            }

            requestedItems = data.items;
        }

        const seenListings = new Set();

        const preparedItems = [];

        let seller = null;
        let subtotal = 0;

        /* ======================================
           Validate Items and Reserve Stock
        ====================================== */

        for (const item of requestedItems) {

            validateId(item.listing);

            const listingId = String(item.listing);

            if (seenListings.has(listingId)) {
                throw new ApiError(
                    400,
                    "Duplicate listing in order"
                );
            }

            seenListings.add(listingId);

            const quantity = validateQuantity(
                item.quantity
            );

            const listing = await Listing.findOne({
                _id: item.listing,
                status: "active",
                deletedAt: null,
                availableQuantity: { $gte: quantity },
                minimumOrderQuantity: { $lte: quantity },
                $or: [
                    { expiryDate: null },
                    { expiryDate: { $gt: new Date() } }
                ]
            }).session(session);

            if (!listing) {
                throw new ApiError(
                    409,
                    "Listing unavailable or insufficient stock"
                );
            }

            if (String(listing.seller) === String(buyerId)) {
                throw new ApiError(
                    400,
                    "Cannot purchase your own listing"
                );
            }

            if (!seller) {
                seller = await verifySeller(
                    listing.seller,
                    session
                );
            }

            if (
                String(seller._id) !== String(listing.seller) ||
                seller.role !== listing.sellerType
            ) {
                throw new ApiError(
                    400,
                    "All items must belong to the same seller"
                );
            }

            const category = await Category.exists({
                _id: listing.category,
                isActive: true
            }).session(session);

            if (!category) {
                throw new ApiError(
                    409,
                    "Listing category unavailable"
                );
            }

            if (!listing.deliveryOptions.includes(deliveryMethod)) {
                throw new ApiError(
                    400,
                    "Delivery method not supported by listing"
                );
            }

            if (offer && (
                String(offer.seller) !== String(listing.seller) ||
                offer.unit !== listing.unit ||
                !listing.isNegotiable
            )) {
                throw new ApiError(
                    409,
                    "Offer no longer matches listing"
                );
            }

            const originalPrice = rupeesToPaise(
                listing.pricePerUnit
            );

            const pricePerUnit = offer
                ? rupeesToPaise(offer.finalPricePerUnit)
                : originalPrice;

            const itemSubtotal = calculateSubtotal(
                quantity,
                pricePerUnit
            );

            if (
                !Number.isSafeInteger(itemSubtotal) ||
                itemSubtotal < 1
            ) {
                throw new ApiError(
                    400,
                    "Invalid item amount"
                );
            }

            subtotal += itemSubtotal;

            if (!Number.isSafeInteger(subtotal)) {
                throw new ApiError(400, "Order amount too large");
            }

            const remaining = Number(
                (listing.availableQuantity - quantity)
                    .toFixed(3)
            );

            const stockUpdate = await Listing.updateOne(
                {
                    _id: listing._id,
                    status: "active",
                    deletedAt: null,
                    availableQuantity: listing.availableQuantity
                },
                {
                    $set: {
                        availableQuantity: remaining,
                        status: remaining === 0
                            ? "sold_out"
                            : "active"
                    }
                },
                {
                    session,
                    runValidators: true
                }
            );

            if (!stockUpdate.modifiedCount) {
                throw new ApiError(
                    409,
                    "Stock changed. Please retry"
                );
            }

            const image = await ListingImage.findOne({
                listing: listing._id,
                isActive: true,
                isPrimary: true
            }).session(session);

            preparedItems.push({

                listing: listing._id,

                category: listing.category,

                productSnapshot: {
                    title: listing.title,
                    cropName: listing.cropName,
                    variety: listing.variety,
                    imageUrl: image?.imageUrl,
                    qualityGrade: listing.qualityGrade,
                    farmingType: listing.farmingType,
                    isOrganicCertified:
                        listing.isOrganicCertified,
                    harvestDate: listing.harvestDate
                },

                quantity,

                unit: listing.unit,

                originalPricePerUnit: originalPrice,

                pricePerUnit,

                subtotal: itemSubtotal,

                discountAmount: 0,

                totalAmount: itemSubtotal,

                currency: "INR"
            });
        }

        /* ======================================
           Calculate Final Amount
        ====================================== */

        const deliveryCharge = 0;
        const platformFee = 0;
        const taxAmount = 0;
        const discountAmount = 0;

        const amounts = calculateOrderAmount({
            subtotal,
            deliveryCharge,
            platformFee,
            taxAmount,
            discountAmount
        });

        /* ======================================
           Create Order Document
        ====================================== */

        const [order] = await Order.create(
            [{
                buyer: buyerId,
                seller: seller._id,
                sellerType: seller.role,
                orderType,
                offer: offer?._id || null,

                subtotal,
                deliveryCharge,
                platformFee,
                taxAmount,
                discountAmount,
                totalAmount: amounts.totalAmount,

                currency: "INR",

                deliveryMethod,

                deliveryAddress: data.deliveryAddress
                    ? getDeliveryAddress(data.deliveryAddress)
                    : undefined,

                paymentMethod,

                paymentStatus: "pending",

                orderStatus: "pending",

                notes: data.notes
            }],
            { session }
        );

        const items = await OrderItem.create(
            preparedItems.map(item => ({
                ...item,
                order: order._id
            })),
            { session, ordered: true }
        );

        /* ======================================
           Convert Accepted Offer
        ====================================== */

        if (offer) {

            const converted = await Offer.updateOne(
                {
                    _id: offer._id,
                    status: "accepted",
                    order: null,
                    expiresAt: { $gt: new Date() }
                },
                {
                    $set: {
                        status: "converted",
                        order: order._id
                    }
                },
                {
                    session,
                    runValidators: true
                }
            );

            if (!converted.modifiedCount) {
                throw new ApiError(
                    409,
                    "Offer already converted or unavailable"
                );
            }
        }

        /* ======================================
           Update Profile Statistics
        ====================================== */

        await Buyer.updateOne(
            { user: buyerId },
            { $inc: { totalOrders: 1 } },
            { session }
        );

        const SellerProfile = seller.role === "farmer"
            ? Farmer
            : FPO;

        await SellerProfile.updateOne(
            { user: seller._id },
            { $inc: { totalOrders: 1 } },
            { session }
        );

        return { order, items };
    });
};

/* ==========================================
   Get Order Details
========================================== */

const getOrderById = async (userId, orderId) => {

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo", "admin"]
    );

    validateId(orderId);

    const user = await User.findById(userId);

    const filter = { _id: orderId };

    if (user.role !== "admin") {
        filter.$or = [
            { buyer: userId },
            { seller: userId }
        ];
    }

    const order = await Order.findOne(filter)
        .populate("buyer", "fullName profileImage")
        .populate("seller", "fullName profileImage");

    if (!order) {
        throw new ApiError(404, "Order not found");
    }

    const items = await OrderItem.find({
        order: order._id
    }).lean();

    return { order, items };
};

/* ==========================================
   Get My Orders
========================================== */

const getMyOrders = async (userId, query = {}) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    const { page, limit, skip } = getPagination(query);

    const filter = user.role === "buyer"
        ? { buyer: userId }
        : { seller: userId };

    if (query.orderStatus) {
        filter.orderStatus = String(query.orderStatus);
    }

    if (query.paymentStatus) {
        filter.paymentStatus = String(query.paymentStatus);
    }

    const [orders, total] = await Promise.all([

        Order.find(filter)
            .populate("buyer", "fullName profileImage")
            .populate("seller", "fullName profileImage")
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),

        Order.countDocuments(filter)
    ]);

    return {
        orders,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Confirm Order
========================================== */

const confirmOrder = async (sellerId, orderId) => {

    await verifySeller(sellerId);

    validateId(orderId);

    const order = await Order.findOneAndUpdate(
        {
            _id: orderId,
            seller: sellerId,
            orderStatus: "pending",
            $or: [
                { paymentStatus: "paid" },
                {
                    paymentMethod: "cod",
                    paymentStatus: "pending"
                }
            ]
        },
        {
            $set: {
                orderStatus: "confirmed",
                confirmedAt: new Date()
            }
        },
        { new: true, runValidators: true }
    );

    if (!order) {
        throw new ApiError(
            409,
            "Order cannot be confirmed"
        );
    }

    return order;
};

/* ==========================================
   Update Seller Order Status
========================================== */

const updateOrderStatus = async (
    sellerId,
    orderId,
    nextStatus
) => {

    await verifySeller(sellerId);

    validateId(orderId);

    const transitions = {
        processing: "confirmed",
        ready_for_pickup: "processing"
    };

    if (!Object.hasOwn(transitions, nextStatus)) {
        throw new ApiError(
            400,
            "Invalid seller status transition"
        );
    }

    const order = await Order.findOneAndUpdate(
        {
            _id: orderId,
            seller: sellerId,
            orderStatus: transitions[nextStatus]
        },
        {
            $set: {
                orderStatus: nextStatus
            }
        },
        { new: true, runValidators: true }
    );

    if (!order) {
        throw new ApiError(
            409,
            "Order status cannot be changed"
        );
    }

    return order;
};

/* ==========================================
   Cancel Unpaid Order and Restore Stock
========================================== */

const cancelOrder = async (
    userId,
    orderId,
    reason
) => {

    validateId(orderId);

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
            ["buyer", "farmer", "fpo", "admin"],
            session
        );

        const filter = {
            _id: orderId,
            orderStatus: {
                $in: ["pending", "confirmed"]
            },
            paymentStatus: {
                $in: ["pending", "failed"]
            }
        };

        if (user.role !== "admin") {
            filter.$or = [
                { buyer: userId },
                { seller: userId }
            ];
        }

        const order = await Order.findOneAndUpdate(
            filter,
            {
                $set: {
                    orderStatus: "cancelled",
                    cancellationReason: reason.trim(),
                    cancelledBy: userId,
                    cancelledAt: new Date()
                }
            },
            {
                new: true,
                runValidators: true,
                session
            }
        );

        if (!order) {
            throw new ApiError(
                409,
                "Order cannot be cancelled"
            );
        }

        const items = await OrderItem.find({
            order: order._id
        }).session(session);

        if (!items.length) {
            throw new ApiError(
                409,
                "Order items missing"
            );
        }

        for (const item of items) {

            const listing = await Listing.findById(
                item.listing
            ).session(session);

            if (!listing) {
                throw new ApiError(
                    409,
                    "Stock restoration requires review"
                );
            }

            const restoredQuantity = Number(
                (
                    listing.availableQuantity +
                    item.quantity
                ).toFixed(3)
            );

            if (restoredQuantity > listing.quantity) {
                throw new ApiError(
                    409,
                    "Stock restoration exceeds total quantity"
                );
            }

            listing.availableQuantity = restoredQuantity;

            if (
                listing.status === "sold_out" &&
                !listing.deletedAt
            ) {
                listing.status =
                    listing.expiryDate &&
                    listing.expiryDate <= new Date()
                        ? "expired"
                        : "active";
            }

            await listing.save({ session });
        }

        await Buyer.updateOne(
            { user: order.buyer },
            { $inc: { cancelledOrders: 1 } },
            { session }
        );

        return {
            message: "Order cancelled successfully",
            order
        };
    });
};

/* ==========================================
   Confirm Order Completion
========================================== */

const completeOrder = async (buyerId, orderId) => {

    validateId(orderId);

    return withTransaction(async (session) => {

        await verifyAccount(
            buyerId,
            ["buyer"],
            session
        );

        const order = await Order.findOneAndUpdate(
            {
                _id: orderId,
                buyer: buyerId,
                orderStatus: "delivered",
                paymentStatus: "paid"
            },
            {
                $set: {
                    orderStatus: "completed",
                    completedAt: new Date()
                }
            },
            {
                new: true,
                runValidators: true,
                session
            }
        );

        if (!order) {
            throw new ApiError(
                409,
                "Order cannot be completed"
            );
        }

        await Buyer.updateOne(
            { user: buyerId },
            { $inc: { completedOrders: 1 } },
            { session }
        );

        return order;
    });
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createOrder,
    getOrderById,
    getMyOrders,
    confirmOrder,
    updateOrderStatus,
    cancelOrder,
    completeOrder
};
