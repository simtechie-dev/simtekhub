const { clerkClient, getAuth } = require("@clerk/express");

async function requireClerkCustomer(req, res, next) {
  let userId;
  try {
    userId = getAuth(req)?.userId;
  } catch (error) {
    return next(error);
  }
  if (!userId) return res.status(401).json({ message: "Sign in to continue." });

  try {
    const user = await clerkClient.users.getUser(userId);
    const primaryAddress = user.emailAddresses?.find((address) => address.id === user.primaryEmailAddressId);
    const email = String(primaryAddress?.emailAddress || "").trim().toLowerCase();
    if (!email) return res.status(403).json({ message: "A primary email address is required for wallet and order services." });
    req.customer = {
      userId,
      email,
      firstName: user.firstName || "",
      lastName: user.lastName || ""
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

function isAdminCustomer(customer) {
  const allowedEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const allowedUserId = String(process.env.ADMIN_CLERK_USER_ID || "").trim();
  if (!customer) return false;
  return Boolean(
    (allowedUserId && customer.userId === allowedUserId) ||
    (allowedEmail && String(customer.email || "").trim().toLowerCase() === allowedEmail)
  );
}

function requireClerkAdmin(req, res, next) {
  const authorize = (error) => {
    if (error) return next(error);
    if (!isAdminCustomer(req.customer)) {
      return res.status(403).json({ message: "Creator admin access is required." });
    }
    return next();
  };
  if (req.customer) return authorize();
  return requireClerkCustomer(req, res, authorize);
}

module.exports = { requireClerkCustomer, requireClerkAdmin, isAdminCustomer };
