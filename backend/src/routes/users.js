const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/userController');

router.use(protect, authorize('superadmin', 'manager'));

router.get('/', c.list);
router.post('/', rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false }), c.create);
router.patch('/:id', c.update);

module.exports = router;
