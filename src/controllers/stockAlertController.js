const { StockAlert, Product, User } = require('../models');
const { sendStockAlertEmail } = require('../services/mailService');

function parsePositiveInt(value) {
    if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
        return null;
    }
    const num = Number(value);
    return Number.isInteger(num) && num >= 1 ? num : null;
}

async function getActiveUser(userId) {
    return User.findOne({
        where: { id_user: userId, dt_deletedAt: null },
        attributes: ['id_user', 'bt_active'],
    });
}

async function notifyStockAlerts(productId) {
    const product = await Product.findOne({
        where: { id_product: productId, dt_deletedAt: null },
        attributes: ['id_product', 'nm_name'],
    });

    if (!product) {
        return { productFound: false, notifiedCount: 0 };
    }

    const alerts = await StockAlert.findAll({
        where: {
            id_product: product.id_product,
            bt_notified: false,
            dt_deletedAt: null,
        },
        include: [
            {
                model: User,
                required: true,
                where: { bt_active: true, dt_deletedAt: null },
                attributes: ['id_user', 'nm_name', 'ds_email'],
            },
        ],
    });

    if (!alerts.length) {
        return { productFound: true, notifiedCount: 0 };
    }

    const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '');
    const productUrl = `${baseUrl}/product/${product.id_product}`;
    let notifiedCount = 0;

    for (const alert of alerts) {
        await sendStockAlertEmail({
            to: alert.User.ds_email,
            name: alert.User.nm_name,
            productName: product.nm_name,
            productUrl,
        });

        await alert.update({ bt_notified: true });
        notifiedCount += 1;
    }

    return { productFound: true, notifiedCount };
}

const stockAlertController = {
    notifyStockAlerts,

    async getStockAlerts(req, res, next) {
        try {
            const { id } = req.user;

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const alerts = await StockAlert.findAll({
                where: { id_user: id, bt_notified: false, dt_deletedAt: null },
                attributes: ['id_product'],
            });

            return res.status(200).json({ data: alerts.map(a => a.id_product) });
        } catch (error) {
            next(error);
        }
    },

    async checkStockAlert(req, res, next) {
        try {
            const { id } = req.user;
            const parsedProductId = parsePositiveInt(req.params.productId);

            if (!parsedProductId) {
                return res.status(400).json({ message: 'Valid productId is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const existingAlert = await StockAlert.findOne({
                where: { id_user: id, id_product: parsedProductId, bt_notified: false, dt_deletedAt: null },
                attributes: ['id_product'],
            });

            return res.status(200).json({
                data: {
                    productId: parsedProductId,
                    active: Boolean(existingAlert),
                },
            });
        } catch (error) {
            next(error);
        }
    },

    async createStockAlert(req, res, next) {
        try {
            const { id } = req.user;
            const parsedProductId = parsePositiveInt(req.params.productId);

            if (!parsedProductId) {
                return res.status(400).json({ message: 'Valid productId is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const product = await Product.findOne({
                where: { id_product: parsedProductId, dt_deletedAt: null },
                attributes: ['id_product'],
            });

            if (!product) {
                return res.status(404).json({ message: 'Product not found.' });
            }

            const existingAlert = await StockAlert.findOne({
                where: { id_user: id, id_product: parsedProductId },
                paranoid: false,
            });

            if (existingAlert && !existingAlert.dt_deletedAt) {
                if (existingAlert.bt_notified) {
                    await existingAlert.update({ bt_notified: false });
                }

                return res.status(200).json({
                    data: {
                        productId: parsedProductId,
                        active: true,
                    },
                });
            }

            if (existingAlert && existingAlert.dt_deletedAt) {
                await existingAlert.restore();
                await existingAlert.update({ bt_notified: false });
            } else {
                await StockAlert.create({
                    id_user: id,
                    id_product: parsedProductId,
                    bt_notified: false,
                });
            }

            return res.status(201).json({
                data: {
                    productId: parsedProductId,
                    active: true,
                },
            });
        } catch (error) {
            next(error);
        }
    },

    async removeStockAlert(req, res, next) {
        try {
            const { id } = req.user;
            const parsedProductId = parsePositiveInt(req.params.productId);

            if (!parsedProductId) {
                return res.status(400).json({ message: 'Valid productId is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            await StockAlert.destroy({
                where: { id_user: id, id_product: parsedProductId, dt_deletedAt: null },
            });

            return res.status(200).json({
                data: {
                    productId: parsedProductId,
                    active: false,
                },
            });
        } catch (error) {
            next(error);
        }
    },

    async notify(req, res, next) {
        try {
            const { id } = req.user;
            const parsedProductId = parsePositiveInt(req.params.productId);

            if (!parsedProductId) {
                return res.status(400).json({ message: 'Valid productId is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const result = await notifyStockAlerts(parsedProductId);
            if (!result.productFound) {
                return res.status(404).json({ message: 'Product not found.' });
            }

            return res.status(200).json({
                data: {
                    notifiedCount: result.notifiedCount,
                },
            });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = stockAlertController;
