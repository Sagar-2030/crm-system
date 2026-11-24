const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/reportController');

router.use(protect, authorize('superadmin', 'manager'));

router.get('/overview', c.overview);
router.get('/summary', c.summary);
router.get('/team', c.team);
router.get('/saved', c.savedList);
router.post('/saved', c.savedCreate);
router.patch('/saved/:id', c.savedUpdate);
router.delete('/saved/:id', c.savedDelete);
router.post('/preview', c.preview);

module.exports = router;
