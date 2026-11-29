const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    // Hashed with bcryptjs in the auth route — never store a plain password.
    passwordHash: { type: String, required: [true, 'Password hash is required'] },
    role: {
      type: String,
      enum: ['admin', 'manager', 'employee'],
      default: 'employee',
      required: true,
    },
    // Optional link to the matching Employee record (for managers/employees).
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
