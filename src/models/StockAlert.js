const { DataTypes } = require('sequelize');
const db = require('../config/database');

const StockAlert = db.define('StockAlert', {
    id_user: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        allowNull: false,
    },
    id_product: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        allowNull: false,
    },
    bt_notified: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
    },
}, {
    tableName: 'tb_stock_alerts',
    timestamps: true,
    paranoid: true,
    createdAt: 'dt_createdAt',
    updatedAt: 'dt_updatedAt',
    deletedAt: 'dt_deletedAt',
});

module.exports = StockAlert;
