const router = require('express').Router();
const userController = require('../controllers/userController');
const authMiddleware = require('../middlewares/authMiddleware');

router.post('/register', userController.createUser);
router.post('/login', userController.login);
router.post('/password/forgot', userController.forgotPassword);
router.post('/password/verify', userController.verifyResetCode);
router.post('/password/reset', userController.resetPassword);
router.put('/user', authMiddleware, userController.updateUser);
router.patch('/user/password', authMiddleware, userController.updatePassword);
router.patch('/user/deactivate', authMiddleware, userController.deactivateUser);

module.exports = router;
