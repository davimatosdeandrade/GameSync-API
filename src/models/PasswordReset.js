const { DataTypes } = require('sequelize');
const db = require('../config/database');

const PasswordReset = db.define('PasswordReset', {
    id_passwordReset: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
    },
    id_user: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    ds_code: {
        type: DataTypes.STRING(255),
        allowNull: false,
    },
    dt_expiresAt: {
        type: DataTypes.DATE,
        allowNull: false,
    },
    bt_used: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
    },
}, {
    tableName: 'tb_password_resets',
    timestamps: true,
    paranoid: true,
    createdAt: 'dt_createdAt',
    updatedAt: 'dt_updatedAt',
    deletedAt: 'dt_deletedAt',
});

module.exports = PasswordReset;
