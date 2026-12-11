const router = require('express').Router();
const cartController = require('../controllers/cartController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/cart', authMiddleware, cartController.getCart);
router.post('/cart/items', authMiddleware, cartController.addItem);
router.patch('/cart/items/:offerId', authMiddleware, cartController.updateItemQuantity);
router.delete('/cart/items/:offerId', authMiddleware, cartController.removeItem);
router.post('/cart/coupon', authMiddleware, cartController.applyCoupon);
router.delete('/cart/coupon', authMiddleware, cartController.removeCoupon);
router.delete('/cart', authMiddleware, cartController.clearCart);

module.exports = router;
