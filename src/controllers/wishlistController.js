const Sequelize = require('sequelize');
const { Wishlist, Product, Type, Media, Category, Offer, Store, Code, User } = require('../models');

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

async function getOffersByProductIds(productIds) {
    if (!productIds.length) return {};

    const offers = await Offer.findAll({
        where: { id_product: productIds, dt_deletedAt: null },
        attributes: [
            'id_offer',
            'id_product',
            'vl_price',
            [Sequelize.fn('COUNT', Sequelize.col('Codes.id_code')), 'stock'],
        ],
        include: [
            {
                model: Store,
                required: true,
                where: { dt_deletedAt: null },
                attributes: ['id_store', 'nm_name'],
            },
            {
                model: Code,
                required: false,
                where: { tp_status: 'available', dt_deletedAt: null },
                attributes: [],
            },
        ],
        group: ['Offer.id_offer', 'Store.id_store'],
        subQuery: false,
    });

    return offers.reduce((acc, o) => {
        const data = o.toJSON();
        if (Number(data.stock) <= 0) return acc;

        if (!acc[data.id_product]) acc[data.id_product] = [];
        acc[data.id_product].push({
            id: data.id_offer,
            price: data.vl_price,
            stock: Number(data.stock),
            store: data.Store ? { id: data.Store.id_store, name: data.Store.nm_name } : null,
        });
        return acc;
    }, {});
}

const wishlistController = {
    async getWishlist(req, res, next) {
        try {
            const { id } = req.user;

            const user = await getActiveUser(id);
            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }
            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const wishlistItems = await Wishlist.findAll({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_user', 'id_product', 'dt_createdAt'],
                include: [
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
                                where: { tp_type: 'cover', tp_aspect: '9:16', dt_deletedAt: null },
                                attributes: ['id_media', 'tp_type', 'tp_aspect', 'url'],
                            },
                            {
                                model: Category,
                                required: false,
                                where: { dt_deletedAt: null },
                                attributes: ['id_category', 'nm_name'],
                                through: { attributes: [] },
                            },
                        ],
                    },
                ],
                order: [['dt_createdAt', 'DESC']],
            });

            if (!wishlistItems.length) {
                return res.status(200).json({ data: [] });
            }

            const productIds = wishlistItems.map(item => item.id_product);
            const offersByProduct = await getOffersByProductIds(productIds);

            const formatted = wishlistItems.map(item => {
                const product = item.toJSON().Product;
                const cover = product.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '9:16')[0];

                return {
                    id: product.id_product,
                    name: product.nm_name,
                    type: product.Type ? { id: product.Type.id_type, name: product.Type.nm_name } : null,
                    cover: cover ? {
                        id: cover.id_media,
                        type: cover.tp_type,
                        aspect: cover.tp_aspect,
                        url: cover.url,
                    } : null,
                    categories: product.Categories?.map(c => ({
                        id: c.id_category,
                        name: c.nm_name,
                    })) ?? [],
                    offers: offersByProduct[product.id_product] ?? [],
                };
            });

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async checkWishlist(req, res, next) {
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

            const existingItem = await Wishlist.findOne({
                where: { id_user: id, id_product: parsedProductId, dt_deletedAt: null },
                attributes: ['id_product'],
            });

            return res.status(200).json({
                data: {
                    productId: parsedProductId,
                    inWishlist: Boolean(existingItem),
                },
            });
        } catch (error) {
            next(error);
        }
    },

    async addToWishlist(req, res, next) {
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

            const existingItem = await Wishlist.findOne({
                where: { id_user: id, id_product: parsedProductId },
                paranoid: false,
            });

            if (existingItem && !existingItem.dt_deletedAt) {
                return res.status(200).json({
                    data: {
                        productId: parsedProductId,
                        inWishlist: true,
                    },
                });
            }

            if (existingItem && existingItem.dt_deletedAt) {
                await existingItem.restore();
            } else {
                await Wishlist.create({
                    id_user: id,
                    id_product: parsedProductId,
                });
            }

            return res.status(201).json({
                data: {
                    productId: parsedProductId,
                    inWishlist: true,
                },
            });
        } catch (error) {
            next(error);
        }
    },

    async removeFromWishlist(req, res, next) {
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

            await Wishlist.destroy({
                where: { id_user: id, id_product: parsedProductId, dt_deletedAt: null },
            });

            return res.status(200).json({
                data: {
                    productId: parsedProductId,
                    inWishlist: false,
                },
            });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = wishlistController;
