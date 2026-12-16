// User management (admin). No tenantId anywhere here: the tenant plugin adds it.
const AppError = require('../utils/AppError');
const User = require('../models/User');
const { hashPassword } = require('./authService');

async function listUsers({ role, page, limit }) {
  const filter = role ? { role } : {};
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: 1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items, page, limit, total, pages: Math.ceil(total / limit) };
}

async function getUser(id) {
  const user = await User.findById(id);
  if (!user) throw AppError.notFound('User');
  return user;
}

async function createUser({ name, email, password, role }) {
  if (await User.exists({ email })) throw AppError.conflict('A user with this email already exists in this tenant');
  return User.create({ name, email, role, passwordHash: await hashPassword(password) });
}

async function updateUser(id, data) {
  const user = await User.findByIdAndUpdate(id, data, { returnDocument: 'after', runValidators: true });
  if (!user) throw AppError.notFound('User');
  return user;
}

async function deleteUser(id, currentUserId) {
  if (String(id) === String(currentUserId)) throw AppError.conflict('You cannot delete your own account');
  const user = await User.findByIdAndDelete(id);
  if (!user) throw AppError.notFound('User');
}

module.exports = { listUsers, getUser, createUser, updateUser, deleteUser };
