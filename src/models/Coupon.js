const { DataTypes } = require('sequelize');
const db = require('../config/database');

const Coupon = db.define('Coupon', {
    id_coupon: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
    },
    ds_code: {
        type: DataTypes.STRING(50),
        allowNull: false,
        unique: true,
    },
    tp_discount: {
        type: DataTypes.ENUM('percentage', 'fixed'),
        allowNull: false,
        defaultValue: 'percentage',
    },
    vl_discount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
    },
    vl_minOrder: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0.00,
    },
    vl_stock: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    bt_active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
    },
    dt_expiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
    },
}, {
    tableName: 'tb_coupons',
    timestamps: true,
    paranoid: true,
    createdAt: 'dt_createdAt',
    updatedAt: 'dt_updatedAt',
    deletedAt: 'dt_deletedAt',
});

module.exports = Coupon;
