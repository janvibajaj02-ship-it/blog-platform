const jwt = require('jsonwebtoken');
const User = require('../models/User');

exports.protect = async (req, res, next) => {
  const token = req.cookies.token || (req.headers.authorization?.startsWith('Bearer ') && req.headers.authorization.split(' ')[1]);
  if (!token)  return res.status(401).json({ message: 'Please log in' });
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Invalid or expired sessions' });
  }
  const user = await User.findById(decoded.id);
  if (!user || user.accountStatus !== 'active' || (decoded.sessionVersion || 0) !== (user.sessionVersion || 0)) {
    return res.status(401).json({ message: 'Account unavailable or session expired' });
  }
  req.user = user;
  req.auth = decoded;
  next();
};

exports.authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have permission' });
  next();
};
