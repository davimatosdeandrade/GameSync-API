const router = require('express').Router();
const stockAlertController = require('../controllers/stockAlertController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/stock-alerts', authMiddleware, stockAlertController.getStockAlerts);
router.get('/stock-alerts/:productId', authMiddleware, stockAlertController.checkStockAlert);
router.post('/stock-alerts/:productId', authMiddleware, stockAlertController.createStockAlert);
router.delete('/stock-alerts/:productId', authMiddleware, stockAlertController.removeStockAlert);
router.post('/stock-alerts/:productId/notify', authMiddleware, stockAlertController.notify);

module.exports = router;
