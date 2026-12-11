const Sequelize = require('sequelize');
const { Cart, CartItem, Coupon, Offer, Product, Type, Media, Store, Code, User } = require('../models');

function emptyCartResponse() {
    return {
        items: [],
        totalItems: 0,
        subtotal: 0,
        coupon: null,
        discount: 0,
        total: 0,
    };
}

function parsePositiveInt(value) {
    if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
        return null;
    }
    const num = Number(value);
    return Number.isInteger(num) && num >= 1 ? num : null;
}

function validateCoupon(coupon, subtotal) {
    if (!coupon) {
        return { valid: false, status: 404, message: 'Cupom não encontrado.' };
    }

    if (!coupon.bt_active) {
        return { valid: false, status: 400, message: 'Este cupom não está ativo.' };
    }

    if (coupon.dt_expiresAt && new Date(coupon.dt_expiresAt).getTime() < Date.now()) {
        return { valid: false, status: 400, message: 'Este cupom expirou.' };
    }

    if (Number(coupon.vl_stock) <= 0) {
        return { valid: false, status: 400, message: 'Este cupom está esgotado.' };
    }

    const minOrder = Number(coupon.vl_minOrder);
    if (subtotal < minOrder) {
        const minOrderFormatted = minOrder.toFixed(2).replace('.', ',');
        return {
            valid: false,
            status: 400,
            message: `Valor mínimo de R$ ${minOrderFormatted} para usar este cupom.`,
        };
    }

    return { valid: true };
}

function calculateDiscount(coupon, subtotal) {
    const discountValue = Number(coupon.vl_discount);
    const rawDiscount = coupon.tp_discount === 'percentage'
        ? Math.min((subtotal * discountValue) / 100, subtotal)
        : Math.min(discountValue, subtotal);

    return Number(rawDiscount.toFixed(2));
}

function formatCoupon(coupon) {
    return {
        id: coupon.id_coupon,
        code: coupon.ds_code,
        discountType: coupon.tp_discount,
        discountValue: Number(coupon.vl_discount),
        minOrder: Number(coupon.vl_minOrder),
        stock: Number(coupon.vl_stock),
    };
}

async function getActiveUser(userId) {
    return User.findOne({
        where: { id_user: userId, dt_deletedAt: null },
        attributes: ['id_user', 'bt_active'],
    });
}

async function getStockByOfferIds(offerIds) {
    if (!offerIds.length) return {};

    const rows = await Code.findAll({
        where: { id_offer: offerIds, tp_status: 'available', dt_deletedAt: null },
        attributes: [
            'id_offer',
            [Sequelize.fn('COUNT', Sequelize.col('id_code')), 'stock'],
        ],
        group: ['id_offer'],
        raw: true,
    });

    return rows.reduce((acc, row) => {
        acc[row.id_offer] = Number(row.stock);
        return acc;
    }, {});
}

async function findValidOfferWithStock(offerId) {
    const offer = await Offer.findOne({
        where: { id_offer: offerId, dt_deletedAt: null },
        attributes: ['id_offer', 'id_product', 'id_store', 'vl_price'],
        include: [
            {
                model: Store,
                required: true,
                where: { dt_deletedAt: null },
                attributes: ['id_store'],
            },
            {
                model: Product,
                required: true,
                where: { dt_deletedAt: null },
                attributes: ['id_product'],
            },
        ],
    });

    if (!offer) return null;

    const stock = await Code.count({
        where: { id_offer: offer.id_offer, tp_status: 'available', dt_deletedAt: null },
    });

    return { offer, stock: Number(stock) };
}

async function getOrCreateCart(userId) {
    const existingCart = await Cart.findOne({
        where: { id_user: userId },
        paranoid: false,
    });

    if (existingCart) {
        if (existingCart.dt_deletedAt) {
            await existingCart.restore();
        }
        return existingCart;
    }

    return Cart.create({ id_user: userId });
}

async function getFormattedCart(userId) {
    const cart = await Cart.findOne({
        where: { id_user: userId, dt_deletedAt: null },
        attributes: ['id_cart', 'id_coupon'],
    });

    if (!cart) {
        return emptyCartResponse();
    }

    const cartItems = await CartItem.findAll({
        where: { id_cart: cart.id_cart, dt_deletedAt: null },
        attributes: ['id_cart', 'id_offer', 'vl_quantity', 'dt_createdAt'],
        include: [
            {
                model: Offer,
                required: true,
                where: { dt_deletedAt: null },
                attributes: ['id_offer', 'vl_price'],
                include: [
                    {
                        model: Store,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_store', 'nm_name'],
                    },
                    {
                        model: Product,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_product', 'nm_name'],
                        include: [
                            {
                                model: Type,
                                required: false,
                                where: { dt_deletedAt: null },
                                attributes: ['id_type', 'nm_name'],
                            },
                            {
                                model: Media,
                                as: 'Medias',
                                required: false,
                                where: { tp_type: 'cover', tp_aspect: '16:9', dt_deletedAt: null },
                                attributes: ['id_media', 'tp_type', 'tp_aspect', 'url'],
                            },
                        ],
                    },
                ],
            },
        ],
        order: [['dt_createdAt', 'ASC']],
    });

    if (!cartItems.length) {
        if (cart.id_coupon !== null) {
            await cart.update({ id_coupon: null });
        }
        return emptyCartResponse();
    }

    const offerIds = cartItems.map(item => item.id_offer);
    const stockByOffer = await getStockByOfferIds(offerIds);

    let totalItems = 0;
    let rawSubtotal = 0;

    const items = cartItems.map(ci => {
        const data = ci.toJSON();
        const offer = data.Offer;
        const product = offer.Product;
        const cover = product.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '16:9')[0];
        const price = Number(offer.vl_price);
        const quantity = Number(data.vl_quantity);

        totalItems += quantity;
        rawSubtotal += price * quantity;

        return {
            offerId: offer.id_offer,
            quantity,
            price,
            stock: stockByOffer[offer.id_offer] ?? 0,
            store: {
                id: offer.Store.id_store,
                name: offer.Store.nm_name,
            },
            product: {
                id: product.id_product,
                name: product.nm_name,
                type: product.Type ? { id: product.Type.id_type, name: product.Type.nm_name } : null,
                cover: cover ? {
                    id: cover.id_media,
                    type: cover.tp_type,
                    aspect: cover.tp_aspect,
                    url: cover.url,
                } : null,
            },
        };
    });

    const subtotal = Number(rawSubtotal.toFixed(2));
    let appliedCoupon = null;
    let discount = 0;

    if (cart.id_coupon) {
        const coupon = await Coupon.findOne({
            where: { id_coupon: cart.id_coupon, dt_deletedAt: null },
        });

        const validation = validateCoupon(coupon, subtotal);
        if (validation.valid) {
            appliedCoupon = formatCoupon(coupon);
            discount = calculateDiscount(coupon, subtotal);
        } else {
            await cart.update({ id_coupon: null });
        }
    }

    const total = Number(Math.max(0, subtotal - discount).toFixed(2));

    return {
        items,
        totalItems,
        subtotal,
        coupon: appliedCoupon,
        discount,
        total,
    };
}

const cartController = {
    async getCart(req, res, next) {
        try {
            const { id } = req.user;

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const formatted = await getFormattedCart(id);
            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async addItem(req, res, next) {
        try {
            const { id } = req.user;
            const { offerId, quantity = 1 } = req.body;

            const parsedOfferId = parsePositiveInt(offerId);
            if (!parsedOfferId) {
                return res.status(400).json({ message: 'Valid offerId is required.' });
            }

            const parsedQuantity = parsePositiveInt(quantity);
            if (!parsedQuantity) {
                return res.status(400).json({ message: 'Quantity must be an integer greater than or equal to 1.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const offerData = await findValidOfferWithStock(parsedOfferId);
            if (!offerData) {
                return res.status(404).json({ message: 'Offer not found.' });
            }

            const cart = await getOrCreateCart(id);

            const existingItem = await CartItem.findOne({
                where: { id_cart: cart.id_cart, id_offer: parsedOfferId },
                paranoid: false,
            });

            const isExistingActive = Boolean(existingItem && !existingItem.dt_deletedAt);
            const finalQuantity = isExistingActive
                ? Number(existingItem.vl_quantity) + parsedQuantity
                : parsedQuantity;

            if (offerData.stock <= 0 || finalQuantity > offerData.stock) {
                return res.status(400).json({
                    message: offerData.stock <= 0
                        ? 'Offer is out of stock.'
                        : 'Requested quantity exceeds available stock.',
                });
            }

            if (existingItem) {
                if (existingItem.dt_deletedAt) {
                    await existingItem.restore();
                }
                await existingItem.update({ vl_quantity: finalQuantity });
            } else {
                await CartItem.create({
                    id_cart: cart.id_cart,
                    id_offer: parsedOfferId,
                    vl_quantity: finalQuantity,
                });
            }

            const formatted = await getFormattedCart(id);
            return res.status(isExistingActive ? 200 : 201).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async updateItemQuantity(req, res, next) {
        try {
            const { id } = req.user;
            const parsedOfferId = parsePositiveInt(req.params.offerId);
            const parsedQuantity = parsePositiveInt(req.body.quantity);

            if (!parsedOfferId) {
                return res.status(400).json({ message: 'Valid offerId is required.' });
            }

            if (!parsedQuantity) {
                return res.status(400).json({ message: 'Quantity must be an integer greater than or equal to 1.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const cart = await Cart.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_cart'],
            });

            if (!cart) {
                return res.status(404).json({ message: 'Cart item not found.' });
            }

            const item = await CartItem.findOne({
                where: { id_cart: cart.id_cart, id_offer: parsedOfferId, dt_deletedAt: null },
            });

            if (!item) {
                return res.status(404).json({ message: 'Cart item not found.' });
            }

            const offerData = await findValidOfferWithStock(parsedOfferId);
            if (!offerData) {
                return res.status(404).json({ message: 'Offer not found.' });
            }

            if (offerData.stock <= 0 || parsedQuantity > offerData.stock) {
                return res.status(400).json({
                    message: offerData.stock <= 0
                        ? 'Offer is out of stock.'
                        : 'Requested quantity exceeds available stock.',
                });
            }

            await item.update({ vl_quantity: parsedQuantity });

            const formatted = await getFormattedCart(id);
            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async removeItem(req, res, next) {
        try {
            const { id } = req.user;
            const parsedOfferId = parsePositiveInt(req.params.offerId);

            if (!parsedOfferId) {
                return res.status(400).json({ message: 'Valid offerId is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const cart = await Cart.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_cart'],
            });

            if (!cart) {
                return res.status(404).json({ message: 'Cart item not found.' });
            }

            const item = await CartItem.findOne({
                where: { id_cart: cart.id_cart, id_offer: parsedOfferId, dt_deletedAt: null },
            });

            if (!item) {
                return res.status(404).json({ message: 'Cart item not found.' });
            }

            await item.destroy();

            const formatted = await getFormattedCart(id);
            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async applyCoupon(req, res, next) {
        try {
            const { id } = req.user;
            const { code } = req.body;

            const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
            if (!normalizedCode) {
                return res.status(400).json({ message: 'Coupon code is required.' });
            }

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const currentCart = await getFormattedCart(id);
            if (!currentCart.items.length) {
                return res.status(400).json({ message: 'Your cart is empty.' });
            }

            const coupon = await Coupon.findOne({
                where: { ds_code: normalizedCode, dt_deletedAt: null },
            });

            const validation = validateCoupon(coupon, currentCart.subtotal);
            if (!validation.valid) {
                return res.status(validation.status).json({ message: validation.message });
            }

            await Cart.update(
                { id_coupon: coupon.id_coupon },
                { where: { id_user: id, dt_deletedAt: null } }
            );

            const formatted = await getFormattedCart(id);
            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async removeCoupon(req, res, next) {
        try {
            const { id } = req.user;

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const cart = await Cart.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_cart', 'id_coupon'],
            });

            if (cart && cart.id_coupon !== null) {
                await cart.update({ id_coupon: null });
            }

            const formatted = await getFormattedCart(id);
            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async clearCart(req, res, next) {
        try {
            const { id } = req.user;

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const cart = await Cart.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_cart', 'id_coupon'],
            });

            if (cart) {
                await CartItem.destroy({
                    where: { id_cart: cart.id_cart, dt_deletedAt: null },
                });

                if (cart.id_coupon !== null) {
                    await cart.update({ id_coupon: null });
                }
            }

            return res.status(200).json({ data: emptyCartResponse() });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = cartController;
