const Sequelize = require('sequelize');
const { Product, Offer, Category, Media, Type, Developer, Distributor, Language, Store, Code, Highlight } = require('../models');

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

const productController = {
    async getCatalog(req, res, next) {
        try {
            const { search } = req.query;

            const where = { dt_deletedAt: null };
            if (search) {
                where.nm_name = { [Sequelize.Op.like]: `%${search}%` };
            }

            const products = await Product.findAll({
                where,
                attributes: ['id_product', 'nm_name'],
                include: [
                    {
                        model: Type,
                        required: true,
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
            });

            if (!products.length) {
                return res.status(200).json({ data: [] });
            }

            const productIds = products.map(p => p.id_product);
            const offersByProduct = await getOffersByProductIds(productIds);

            const formatted = products.map(p => {
                const data = p.toJSON();
                const cover = data.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '9:16')[0];

                return {
                    id: data.id_product,
                    name: data.nm_name,
                    type: data.Type ? { id: data.Type.id_type, name: data.Type.nm_name } : null,
                    cover: cover ? {
                        id: cover.id_media,
                        type: cover.tp_type,
                        aspect: cover.tp_aspect,
                        url: cover.url,
                    } : null,
                    categories: data.Categories?.map(c => ({
                        id: c.id_category,
                        name: c.nm_name,
                    })) ?? [],
                    offers: offersByProduct[data.id_product] ?? [],
                };
            });

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async getHighlights(req, res, next) {
        try {
            const highlights = await Highlight.findAll({
                where: { dt_deletedAt: null },
                attributes: ['id_highlight', 'nm_name'],
                include: [
                    {
                        model: Product,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_product', 'nm_name'],
                        include: [
                            {
                                model: Type,
                                required: true,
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
            });

            if (!highlights.length) {
                return res.status(200).json({ data: [] });
            }

            const productIds = highlights.flatMap(h => h.Products.map(p => p.id_product));
            const offersByProduct = await getOffersByProductIds(productIds);

            const formatted = highlights.map(h => {
                const data = h.toJSON();

                return {
                    id: data.id_highlight,
                    name: data.nm_name,
                    products: data.Products?.map(p => {
                        const cover = p.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '16:9')[0];

                        return {
                            id: p.id_product,
                            name: p.nm_name,
                            type: p.Type ? { id: p.Type.id_type, name: p.Type.nm_name } : null,
                            cover: cover ? {
                                id: cover.id_media,
                                type: cover.tp_type,
                                aspect: cover.tp_aspect,
                                url: cover.url,
                            } : null,
                            categories: p.Categories?.map(c => ({
                                id: c.id_category,
                                name: c.nm_name,
                            })) ?? [],
                            offers: offersByProduct[p.id_product] ?? [],
                        };
                    }) ?? [],
                };
            });

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async getProductByPk(req, res, next) {
        try {
            const { id } = req.params;

            const product = await Product.findOne({
                where: { id_product: id, dt_deletedAt: null },
                attributes: ['id_product', 'nm_name', 'ds_desc', 'dt_release'],
                include: [
                    {
                        model: Type,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_type', 'nm_name'],
                    },
                    {
                        model: Distributor,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_distributor', 'nm_name'],
                    },
                    {
                        model: Developer,
                        required: true,
                        where: { dt_deletedAt: null },
                        attributes: ['id_developer', 'nm_name'],
                    },
                    {
                        model: Media,
                        as: 'Medias',
                        required: false,
                        where: { tp_type: ['screenshot', 'trailer', 'gameplay', 'cover'], dt_deletedAt: null },
                        attributes: ['id_media', 'tp_type', 'tp_aspect', 'url'],
                    },
                    {
                        model: Language,
                        required: false,
                        where: { dt_deletedAt: null },
                        attributes: ['id_language', 'nm_name'],
                        through: { attributes: ['bt_audio', 'bt_interface', 'bt_subtitles'] },
                    },
                    {
                        model: Category,
                        required: false,
                        where: { dt_deletedAt: null },
                        attributes: ['id_category', 'nm_name'],
                        through: { attributes: [] },
                    },
                ],
            });

            if (!product) {
                return res.status(404).json({ message: 'Product not found.' });
            }

            const productIds = [product.id_product];
            const offersByProduct = await getOffersByProductIds(productIds);

            const data = product.toJSON();
            const cover = data.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '16:9')[0];

            const formatted = {
                id: data.id_product,
                name: data.nm_name,
                desc: data.ds_desc,
                release: data.dt_release,
                type: data.Type ? { id: data.Type.id_type, name: data.Type.nm_name } : null,
                distributor: data.Distributor ? { id: data.Distributor.id_distributor, name: data.Distributor.nm_name } : null,
                developer: data.Developer ? { id: data.Developer.id_developer, name: data.Developer.nm_name } : null,
                cover: cover ? {
                    id: cover.id_media,
                    type: cover.tp_type,
                    aspect: cover.tp_aspect,
                    url: cover.url,
                } : null,
                medias: data.Medias?.map(m => ({
                    id: m.id_media,
                    type: m.tp_type,
                    aspect: m.tp_aspect,
                    url: m.url,
                })) ?? [],
                languages: data.Languages?.map(l => {
                    const pivot = l.tb_product_languages || l.ProductLanguage;
                    return {
                        id: l.id_language,
                        name: l.nm_name,
                        audio: pivot?.bt_audio ?? false,
                        interface: pivot?.bt_interface ?? false,
                        subtitles: pivot?.bt_subtitles ?? false,
                    };
                }) ?? [],
                categories: data.Categories?.map(c => ({
                    id: c.id_category,
                    name: c.nm_name,
                })) ?? [],
                offers: offersByProduct[data.id_product] ?? [],
            };

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async getSimilarProducts(req, res, next) {
        try {
            const { id } = req.params;

            const product = await Product.findOne({
                where: { id_product: id, dt_deletedAt: null },
                attributes: ['id_product', 'id_developer', 'id_distributor', 'id_type'],
                include: [
                    {
                        model: Category,
                        required: false,
                        where: { dt_deletedAt: null },
                        attributes: ['id_category'],
                        through: { attributes: [] },
                    },
                ],
            });

            if (!product) {
                return res.status(404).json({ message: 'Product not found.' });
            }

            const allProducts = await Product.findAll({
                where: { id_product: { [Sequelize.Op.ne]: product.id_product }, dt_deletedAt: null },
                attributes: ['id_product', 'nm_name', 'id_developer', 'id_distributor', 'id_type', 'dt_release'],
                include: [
                    {
                        model: Type,
                        required: true,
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
                    {
                        model: Category,
                        required: false,
                        where: { dt_deletedAt: null },
                        attributes: ['id_category', 'nm_name'],
                        through: { attributes: [] },
                    },
                ],
            });

            if (!allProducts.length) {
                return res.status(200).json({ data: [] });
            }

            const categoryIds = product.Categories?.map(c => c.id_category) ?? [];
            const limit = Math.min(Math.max(Number(req.query.limit) || 10, 5), 10);

            const scored = allProducts
                .map(p => {
                    const sharedCategories = p.Categories?.filter(c => categoryIds.includes(c.id_category)).length ?? 0;
                    const sameDeveloper = p.id_developer === product.id_developer;
                    const sameDistributor = p.id_distributor === product.id_distributor;
                    const sameType = p.id_type === product.id_type;
                    const isSimilar = sharedCategories > 0 || sameDeveloper;
                    const score = (sharedCategories * 10) + (sameDeveloper ? 5 : 0) + (sameDistributor ? 2 : 0) + (sameType ? 1 : 0);

                    return { product: p, isSimilar, score };
                })
                .sort((a, b) => b.score - a.score || new Date(b.product.dt_release) - new Date(a.product.dt_release));

            const similar = scored.filter(item => item.isSimilar).slice(0, limit);
            const fallback = scored.filter(item => !item.isSimilar).slice(0, Math.max(5 - similar.length, 0));
            const products = [...similar, ...fallback].map(item => item.product);

            const productIds = products.map(p => p.id_product);
            const offersByProduct = await getOffersByProductIds(productIds);

            const formatted = products.map(p => {
                const data = p.toJSON();
                const cover = data.Medias?.filter(m => m.tp_type === 'cover' && m.tp_aspect === '16:9')[0];

                return {
                    id: data.id_product,
                    name: data.nm_name,
                    type: data.Type ? { id: data.Type.id_type, name: data.Type.nm_name } : null,
                    cover: cover ? {
                        id: cover.id_media,
                        type: cover.tp_type,
                        aspect: cover.tp_aspect,
                        url: cover.url,
                    } : null,
                    categories: data.Categories?.map(c => ({
                        id: c.id_category,
                        name: c.nm_name,
                    })) ?? [],
                    offers: offersByProduct[data.id_product] ?? [],
                };
            });

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = productController;
