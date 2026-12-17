const ApiError = require("../utils/ApiError");


const ROLES = Object.freeze({
    FARMER: "farmer",
    BUYER: "buyer",
    FPO: "fpo",
    ADMIN: "admin"
});


const authorizeRoles = (...allowedRoles) => {

    if (
        allowedRoles.length === 0 ||
        allowedRoles.some(
            role => !Object.values(ROLES).includes(role)
        )
    ) {
        throw new Error("Invalid role configuration");
    }

    return (req, res, next) => {

        if (!req.user) {
            return next(
                new ApiError(401, "Authentication required")
            );
        }

        if (!allowedRoles.includes(req.user.role)) {
            return next(
                new ApiError(
                    403,
                    "You are not authorized to access this resource"
                )
            );
        }

        next();
    };
};


const isFarmer = authorizeRoles(ROLES.FARMER);

const isBuyer = authorizeRoles(ROLES.BUYER);

const isFPO = authorizeRoles(ROLES.FPO);

const isAdmin = authorizeRoles(ROLES.ADMIN);

const isSeller = authorizeRoles(
    ROLES.FARMER,
    ROLES.FPO
);


module.exports = {
    ROLES,
    authorizeRoles,
    isFarmer,
    isBuyer,
    isFPO,
    isAdmin,
    isSeller
};