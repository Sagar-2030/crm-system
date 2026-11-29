const router = require('express').Router();
const { protect } = require('../middleware/auth');
const c = require('../controllers/authController');

router.post('/login', c.login);
router.post('/forgot-password', c.requestPasswordReset);
router.post('/reset-password', c.resetPassword);
router.post('/signup', c.signup);
router.post('/bootstrap', c.bootstrap);
router.get('/me', protect, c.me);
router.patch('/profile', protect, c.updateProfile);
router.post('/change-password', protect, c.changePassword);
router.post('/logout', protect, c.logout);
router.post('/logout-all', protect, c.logoutAll);
router.post('/deactivate', protect, c.deactivateAccount);

module.exports = router;
