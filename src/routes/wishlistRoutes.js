const router = require('express').Router();
const wishlistController = require('../controllers/wishlistController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/wishlist', authMiddleware, wishlistController.getWishlist);
router.get('/wishlist/:productId', authMiddleware, wishlistController.checkWishlist);
router.post('/wishlist/:productId', authMiddleware, wishlistController.addToWishlist);
router.delete('/wishlist/:productId', authMiddleware, wishlistController.removeFromWishlist);

module.exports = router;
