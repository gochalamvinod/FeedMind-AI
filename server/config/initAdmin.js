const User = require('../models/User');

/**
 * Bootstrap an administrator account from environment variables if configured.
 */
async function initAdminUser() {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword || !adminPassword.trim()) {
    return null;
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@feedmind.ai').trim().toLowerCase();
  const adminName = (process.env.ADMIN_NAME || 'System Administrator').trim();

  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      name: adminName,
      email: adminEmail,
      password: adminPassword.trim(),
      role: 'admin',
      followedTopics: ['AI', 'Engineering', 'Science'],
    });
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[AdminInit] Created admin account (${adminEmail})`);
    }
  }
  return admin;
}

module.exports = {
  initAdminUser,
};
