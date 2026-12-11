const Sequelize = require('sequelize');
const { Product, Offer, Category, Media, Type, Developer, Distributor, Language, Store, Code, Highlight } = require('../models');

async function getOffersByProductIds(productIds, { includeOutOfStock = false } = {}) {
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
        if (!includeOutOfStock && Number(data.stock) <= 0) return acc;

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

function parseIdList(value) {
    if (!value) return [];
    return String(value)
        .split(',')
        .map(v => Number(v.trim()))
        .filter(n => Number.isInteger(n) && n > 0);
}

function parseNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function parsePositiveInt(value) {
    if (value === undefined || value === null || value === '') return null;
    const num = Number(value);
    return Number.isInteger(num) && num >= 1 ? num : null;
}

const productController = {
    async getCatalogFilters(req, res, next) {
        try {
            const [types, categories, stores, highlights, priceStats] = await Promise.all([
                Type.findAll({
                    where: { dt_deletedAt: null },
                    attributes: ['id_type', 'nm_name'],
                    order: [['nm_name', 'ASC']],
                }),
                Category.findAll({
                    where: { dt_deletedAt: null },
                    attributes: ['id_category', 'nm_name'],
                    order: [['nm_name', 'ASC']],
                }),
                Store.findAll({
                    where: { dt_deletedAt: null },
                    attributes: ['id_store', 'nm_name'],
                    order: [['nm_name', 'ASC']],
                }),
                Highlight.findAll({
                    where: { dt_deletedAt: null },
                    attributes: ['id_highlight', 'nm_name'],
                    order: [['nm_name', 'ASC']],
                }),
                Offer.findOne({
                    where: { dt_deletedAt: null },
                    attributes: [
                        [Sequelize.fn('MIN', Sequelize.col('vl_price')), 'min'],
                        [Sequelize.fn('MAX', Sequelize.col('vl_price')), 'max'],
                    ],
                    raw: true,
                }),
            ]);

            const formatted = {
                types: types.map(t => ({
                    id: t.id_type,
                    name: t.nm_name,
                })),
                categories: categories.map(c => ({
                    id: c.id_category,
                    name: c.nm_name,
                })),
                stores: stores.map(s => ({
                    id: s.id_store,
                    name: s.nm_name,
                })),
                highlights: highlights.map(h => ({
                    id: h.id_highlight,
                    name: h.nm_name,
                })),
                priceRange: {
                    min: priceStats?.min !== null && priceStats?.min !== undefined ? Number(priceStats.min) : 0,
                    max: priceStats?.max !== null && priceStats?.max !== undefined ? Number(priceStats.max) : 0,
                },
            };

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async getCatalog(req, res, next) {
        try {
            const { search, types, categories, stores, minPrice, maxPrice, inStock, sort, highlight } = req.query;

            const typeIds = parseIdList(types);
            const categoryIds = parseIdList(categories);
            const storeIds = parseIdList(stores);
            const minPriceValue = parseNumber(minPrice);
            const maxPriceValue = parseNumber(maxPrice);
            const onlyInStock = inStock === 'true';
            const hasOfferFilter = storeIds.length > 0 || minPriceValue !== null || maxPriceValue !== null || onlyInStock;

            const where = { dt_deletedAt: null };
            if (search) {
                where.nm_name = { [Sequelize.Op.like]: `%${search}%` };
            }
            if (typeIds.length) {
                where.id_type = { [Sequelize.Op.in]: typeIds };
            }

            if (highlight !== undefined && highlight !== '') {
                const highlightId = parsePositiveInt(highlight);
                if (!highlightId) {
                    return res.status(200).json({ data: [] });
                }

                const highlightRecord = await Highlight.findOne({
                    where: { id_highlight: highlightId, dt_deletedAt: null },
                    attributes: ['id_highlight'],
                    include: [
                        {
                            model: Product,
                            required: false,
                            where: { dt_deletedAt: null },
                            attributes: ['id_product'],
                            through: { attributes: [] },
                        },
                    ],
                });

                if (!highlightRecord || !highlightRecord.Products?.length) {
                    return res.status(200).json({ data: [] });
                }

                const highlightProductIds = highlightRecord.Products.map(p => p.id_product);
                where.id_product = { [Sequelize.Op.in]: highlightProductIds };
            }

            const products = await Product.findAll({
                where,
                attributes: ['id_product', 'nm_name', 'dt_release'],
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
            const allOffersByProduct = await getOffersByProductIds(productIds, { includeOutOfStock: true });

            const filtered = products
                .map(p => {
                    const data = p.toJSON();
                    const allOffers = allOffersByProduct[data.id_product] ?? [];
                    const availableOffers = allOffers.filter(o => o.stock > 0);
                    return { data, allOffers, availableOffers };
                })
                .filter(({ data, allOffers, availableOffers }) => {
                    if (categoryIds.length) {
                        const hasCategory = data.Categories?.some(c => categoryIds.includes(c.id_category));
                        if (!hasCategory) return false;
                    }

                    if (hasOfferFilter) {
                        const offerPool = onlyInStock ? availableOffers : allOffers;
                        const hasMatchingOffer = offerPool.some(o => {
                            if (storeIds.length && !storeIds.includes(o.store?.id)) return false;
                            const price = Number(o.price);
                            if (minPriceValue !== null && price < minPriceValue) return false;
                            if (maxPriceValue !== null && price > maxPriceValue) return false;
                            return true;
                        });
                        if (!hasMatchingOffer) return false;
                    }

                    return true;
                });

            if (sort) {
                const getPrices = ({ availableOffers, allOffers }) => {
                    const source = availableOffers.length ? availableOffers : allOffers;
                    return source.map(o => Number(o.price)).filter(Number.isFinite);
                };

                filtered.sort((a, b) => {
                    switch (sort) {
                        case 'name_asc':
                            return a.data.nm_name.localeCompare(b.data.nm_name, 'pt-BR');
                        case 'name_desc':
                            return b.data.nm_name.localeCompare(a.data.nm_name, 'pt-BR');
                        case 'price_asc': {
                            const pricesA = getPrices(a);
                            const pricesB = getPrices(b);
                            const minA = pricesA.length ? Math.min(...pricesA) : Infinity;
                            const minB = pricesB.length ? Math.min(...pricesB) : Infinity;
                            return minA - minB;
                        }
                        case 'price_desc': {
                            const pricesA = getPrices(a);
                            const pricesB = getPrices(b);
                            const maxA = pricesA.length ? Math.max(...pricesA) : -Infinity;
                            const maxB = pricesB.length ? Math.max(...pricesB) : -Infinity;
                            return maxB - maxA;
                        }
                        case 'release_desc':
                            return new Date(b.data.dt_release) - new Date(a.data.dt_release);
                        default:
                            return 0;
                    }
                });
            }

            const formatted = filtered.map(({ data, availableOffers }) => {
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
                    offers: availableOffers,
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

            const validHighlights = highlights
                .map(h => {
                    const data = h.toJSON();
                    return {
                        ...data,
                        Products: (data.Products ?? []).slice(0, 7),
                    };
                })
                .filter(h => h.Products.length >= 4);

            if (!validHighlights.length) {
                return res.status(200).json({ data: [] });
            }

            const productIds = validHighlights.flatMap(h => h.Products.map(p => p.id_product));
            const offersByProduct = await getOffersByProductIds(productIds);

            const formatted = validHighlights.map(data => {
                return {
                    id: data.id_highlight,
                    name: data.nm_name,
                    products: data.Products.map(p => {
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
                    }),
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
            const typePriority = { screenshot: 0, trailer: 1, gameplay: 2, cover: 3 };
            const aspectPriority = { '16:9': 0, '9:16': 1 };
            const medias = [...(data.Medias ?? [])].sort((a, b) => {
                const typeDiff = (typePriority[a.tp_type] ?? 4) - (typePriority[b.tp_type] ?? 4);
                if (typeDiff !== 0) return typeDiff;

                return (aspectPriority[a.tp_aspect] ?? 2) - (aspectPriority[b.tp_aspect] ?? 2);
            });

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
                medias: medias.map(m => ({
                    id: m.id_media,
                    type: m.tp_type,
                    aspect: m.tp_aspect,
                    url: m.url,
                })),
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
            const limit = Math.min(Math.max(Number(req.query.limit) || 7, 4), 7);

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
            const fallback = scored.filter(item => !item.isSimilar).slice(0, Math.max(4 - similar.length, 0));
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
