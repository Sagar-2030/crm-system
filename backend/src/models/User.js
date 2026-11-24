const defineModel = require('./sqlModel');
const bcrypt = require('bcryptjs');
const User = defineModel('User', 'users', { name: 'name', email: 'email', username: 'username', password: 'password', role: 'role', department: 'department', jobTitle: 'job_title', monthlySalesTarget: 'monthly_sales_target', tokenVersion: 'token_version', isActive: 'is_active', emailVerified: 'email_verified', profilePicture: 'profile_picture', lastLogin: 'last_login' }, { role: 'agent', department: 'Sales', jobTitle: 'Sales representative', monthlySalesTarget: 0, tokenVersion: 0, isActive: true, emailVerified: false });
User.prototype.comparePassword = function comparePassword(plain) { return bcrypt.compare(plain, this.password); };
module.exports = User;
