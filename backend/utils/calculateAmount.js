const validateAmount = (amount) => {
    if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new Error("Invalid amount in paise");
    }

    return amount;
};


// Convert rupees to paise

const rupeesToPaise = (amount) => {
    const value = String(amount);

    if (!/^\d+(\.\d{1,2})?$/.test(value)) {
        throw new Error("Invalid rupee amount");
    }

    const [whole, decimal = ""] = value.split(".");

    return validateAmount(
        Number(whole) * 100 +
        Number(decimal.padEnd(2, "0"))
    );
};


// Convert paise to rupees

const paiseToRupees = (amount) => {
    return validateAmount(amount) / 100;
};


// Calculate item subtotal

const calculateSubtotal = (quantity, pricePerUnit) => {
    const value = String(quantity);

    if (!/^\d+(\.\d{1,3})?$/.test(value)) {
        throw new Error("Invalid quantity");
    }

    const [whole, decimal = ""] = value.split(".");

    const scaledQuantity =
        BigInt(whole) * 1000n +
        BigInt(decimal.padEnd(3, "0"));

    if (scaledQuantity <= 0n) {
        throw new Error("Quantity must be greater than zero");
    }

    validateAmount(pricePerUnit);

    const subtotal =
        (scaledQuantity * BigInt(pricePerUnit) + 500n) / 1000n;

    return validateAmount(Number(subtotal));
};


// Calculate percentage amount

const calculatePercentage = (amount, percentage) => {
    validateAmount(amount);

    if (
        !/^\d+(\.\d{1,2})?$/.test(String(percentage)) ||
        Number(percentage) > 100
    ) {
        throw new Error("Invalid percentage");
    }

    const basisPoints = rupeesToPaise(percentage);

    const result =
        (BigInt(amount) * BigInt(basisPoints) + 5000n) / 10000n;

    return validateAmount(Number(result));
};


// Calculate final order amount

const calculateOrderAmount = ({
    subtotal,
    deliveryCharge = 0,
    platformFee = 0,
    taxAmount = 0,
    discountAmount = 0
}) => {

    [
        subtotal,
        deliveryCharge,
        platformFee,
        taxAmount,
        discountAmount
    ].forEach(validateAmount);

    const grossAmount = validateAmount(
        subtotal +
        deliveryCharge +
        platformFee +
        taxAmount
    );

    if (discountAmount > grossAmount) {
        throw new Error("Discount exceeds order amount");
    }

    const totalAmount = grossAmount - discountAmount;

    return {
        subtotal,
        deliveryCharge,
        platformFee,
        taxAmount,
        discountAmount,
        totalAmount,
        currency: "INR"
    };
};


module.exports = {
    rupeesToPaise,
    paiseToRupees,
    calculateSubtotal,
    calculatePercentage,
    calculateOrderAmount
};