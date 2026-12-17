const { randomUUID } = require("crypto");

const generateUniqueId = (prefix = "KC") => {

    if (
        typeof prefix !== "string" ||
        !/^[A-Z0-9]{2,10}$/i.test(prefix)
    ) {
        throw new Error("Invalid ID prefix");
    }

    return `${prefix.toUpperCase()}-${randomUUID().toUpperCase()}`;
};


const generateFarmerId = () => generateUniqueId("FRM");

const generateBuyerId = () => generateUniqueId("BYR");

const generateFpoId = () => generateUniqueId("FPO");

const generateListingId = () => generateUniqueId("LST");

const generateOfferId = () => generateUniqueId("OFR");

const generateOrderId = () => generateUniqueId("KC");

const generatePaymentId = () => generateUniqueId("PAY");

const generateDeliveryId = () => generateUniqueId("DEL");

const generateRefundId = () => generateUniqueId("REF");


module.exports = {
    generateUniqueId,
    generateFarmerId,
    generateBuyerId,
    generateFpoId,
    generateListingId,
    generateOfferId,
    generateOrderId,
    generatePaymentId,
    generateDeliveryId,
    generateRefundId
};