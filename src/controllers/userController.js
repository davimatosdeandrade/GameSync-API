const crypto = require('crypto');
const Sequelize = require('sequelize');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User, PasswordReset } = require('../models');
const { sendPasswordResetEmail } = require('../services/mailService');

const SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_CODE_REGEX = /^\d{6}$/;
const RESET_CODE_EXPIRATION_MS = 15 * 60 * 1000;
const REACTIVATION_DAYS = 30;
const REACTIVATION_WINDOW_MS = REACTIVATION_DAYS * 24 * 60 * 60 * 1000;

async function findValidPasswordReset(normalizedEmail, code) {
    const user = await User.findOne({
        where: { ds_email: normalizedEmail, bt_active: true, dt_deletedAt: null },
        attributes: ['id_user'],
    });

    if (!user) return null;

    const resets = await PasswordReset.findAll({
        where: {
            id_user: user.id_user,
            bt_used: false,
            dt_expiresAt: { [Sequelize.Op.gt]: new Date() },
            dt_deletedAt: null,
        },
        order: [['dt_createdAt', 'DESC']],
    });

    for (const reset of resets) {
        const matches = await bcrypt.compare(code, reset.ds_code);
        if (matches) {
            return { user, reset };
        }
    }

    return null;
}

function generateToken(user) {
    return jwt.sign(
        {
            id: user.id_user,
            accessLevel: user.vl_accessLevel,
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );
}

const userController = {
    async createUser(req, res, next) {
        try {
            const { name, email, password } = req.body;

            const normalizedName = name?.trim();
            const normalizedEmail = email?.trim().toLowerCase();

            if (!normalizedName || !normalizedEmail || !password) {
                return res.status(400).json({ message: 'Name, email and password are required.' });
            }

            if (!EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            if (typeof password !== 'string' || password.length < 8) {
                return res.status(400).json({ message: 'Password must be at least 8 characters long.' });
            }

            const existingUser = await User.findOne({
                where: { ds_email: normalizedEmail },
                attributes: ['id_user'],
                paranoid: false,
            });

            if (existingUser) {
                return res.status(409).json({ message: 'Email is already in use.' });
            }

            const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

            const user = await User.create({
                nm_name: normalizedName,
                ds_email: normalizedEmail,
                ds_password: hashedPassword,
            });

            const token = generateToken(user);
            const data = user.toJSON();

            const formatted = {
                id: data.id_user,
                name: data.nm_name,
                email: data.ds_email,
                accessLevel: data.vl_accessLevel,
                active: data.bt_active,
                createdAt: data.dt_createdAt,
                token: token,
            };

            return res.status(201).json({ data: formatted });
        } catch (error) {
            if (error.name === 'SequelizeUniqueConstraintError') {
                return res.status(409).json({ message: 'Email is already in use.' });
            }
            next(error);
        }
    },

    async login(req, res, next) {
        try {
            const { email, password } = req.body;

            const normalizedEmail = email?.trim().toLowerCase();

            if (!normalizedEmail || !password) {
                return res.status(400).json({ message: 'Email and password are required.' });
            }

            if (!EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            const user = await User.findOne({
                where: { ds_email: normalizedEmail },
                attributes: ['id_user', 'nm_name', 'ds_email', 'ds_password', 'vl_accessLevel', 'bt_active', 'dt_createdAt', 'dt_deletedAt'],
                paranoid: false,
            });

            const isPasswordValid = user && typeof password === 'string'
                ? await bcrypt.compare(password, user.ds_password)
                : false;

            if (!user || !isPasswordValid) {
                return res.status(401).json({ message: 'Invalid email or password.' });
            }

            let reactivated = false;

            if (user.dt_deletedAt) {
                const elapsedMs = Date.now() - new Date(user.dt_deletedAt).getTime();

                if (elapsedMs > REACTIVATION_WINDOW_MS) {
                    return res.status(403).json({ message: 'Account deactivation period has expired.' });
                }

                await user.restore();
                await user.update({ bt_active: true });
                reactivated = true;
            } else if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const token = generateToken(user);
            const data = user.toJSON();

            const formatted = {
                id: data.id_user,
                name: data.nm_name,
                email: data.ds_email,
                accessLevel: data.vl_accessLevel,
                active: data.bt_active,
                createdAt: data.dt_createdAt,
                reactivated,
                token: token,
            };

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },

    async updateUser(req, res, next) {
        try {
            const { id } = req.user;
            const { name, email } = req.body;

            const normalizedName = name?.trim();
            const normalizedEmail = email?.trim().toLowerCase();

            if (!normalizedName || !normalizedEmail) {
                return res.status(400).json({ message: 'Name and email are required.' });
            }

            if (!EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            const user = await User.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_user', 'nm_name', 'ds_email', 'vl_accessLevel', 'bt_active', 'dt_createdAt'],
            });

            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }

            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            if (normalizedEmail !== user.ds_email) {
                const existingUser = await User.findOne({
                    where: {
                        ds_email: normalizedEmail,
                        id_user: { [Sequelize.Op.ne]: user.id_user },
                    },
                    attributes: ['id_user'],
                    paranoid: false,
                });

                if (existingUser) {
                    return res.status(409).json({ message: 'Email is already in use.' });
                }
            }

            await user.update({
                nm_name: normalizedName,
                ds_email: normalizedEmail,
            });

            const data = user.toJSON();

            const formatted = {
                id: data.id_user,
                name: data.nm_name,
                email: data.ds_email,
                accessLevel: data.vl_accessLevel,
                active: data.bt_active,
                createdAt: data.dt_createdAt,
            };

            return res.status(200).json({ data: formatted });
        } catch (error) {
            if (error.name === 'SequelizeUniqueConstraintError') {
                return res.status(409).json({ message: 'Email is already in use.' });
            }
            next(error);
        }
    },

    async updatePassword(req, res, next) {
        try {
            const { id } = req.user;
            const { currentPassword, newPassword } = req.body;

            if (!currentPassword || !newPassword) {
                return res.status(400).json({ message: 'Current password and new password are required.' });
            }

            if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
                return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
            }

            if (currentPassword === newPassword) {
                return res.status(400).json({ message: 'New password must be different from the current password.' });
            }

            const user = await User.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_user', 'ds_password', 'bt_active'],
            });

            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }

            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is inactive.' });
            }

            const isPasswordValid = await bcrypt.compare(currentPassword, user.ds_password);

            if (!isPasswordValid) {
                return res.status(401).json({ message: 'Current password is incorrect.' });
            }

            const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);

            await user.update({
                ds_password: hashedPassword,
            });

            return res.status(200).json({ message: 'Password updated successfully.' });
        } catch (error) {
            next(error);
        }
    },

    async deactivateUser(req, res, next) {
        try {
            const { id } = req.user;
            const { password } = req.body;

            if (!password || typeof password !== 'string') {
                return res.status(400).json({ message: 'Password is required.' });
            }

            const user = await User.findOne({
                where: { id_user: id, dt_deletedAt: null },
                attributes: ['id_user', 'ds_password', 'bt_active'],
            });

            if (!user) {
                return res.status(404).json({ message: 'User not found.' });
            }

            if (!user.bt_active) {
                return res.status(403).json({ message: 'User account is already inactive.' });
            }

            const isPasswordValid = await bcrypt.compare(password, user.ds_password);

            if (!isPasswordValid) {
                return res.status(401).json({ message: 'Current password is incorrect.' });
            }

            await user.update({ bt_active: false });
            await user.destroy();

            return res.status(200).json({
                message: `Account deactivated. You can reactivate it by logging in within ${REACTIVATION_DAYS} days.`,
            });
        } catch (error) {
            next(error);
        }
    },

    async forgotPassword(req, res, next) {
        try {
            const { email } = req.body;
            const normalizedEmail = email?.trim().toLowerCase();

            if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            const user = await User.findOne({
                where: { ds_email: normalizedEmail, bt_active: true, dt_deletedAt: null },
                attributes: ['id_user', 'nm_name', 'ds_email'],
            });

            if (user) {
                await PasswordReset.update(
                    { bt_used: true },
                    { where: { id_user: user.id_user, bt_used: false, dt_deletedAt: null } }
                );

                const code = String(crypto.randomInt(100000, 1000000));
                const hashedCode = await bcrypt.hash(code, SALT_ROUNDS);
                const expiresAt = new Date(Date.now() + RESET_CODE_EXPIRATION_MS);

                await PasswordReset.create({
                    id_user: user.id_user,
                    ds_code: hashedCode,
                    dt_expiresAt: expiresAt,
                    bt_used: false,
                });

                await sendPasswordResetEmail({
                    to: user.ds_email,
                    name: user.nm_name,
                    code,
                });
            }

            return res.status(200).json({
                message: 'Se o e-mail estiver cadastrado, enviamos um código de verificação.',
            });
        } catch (error) {
            next(error);
        }
    },

    async verifyResetCode(req, res, next) {
        try {
            const { email, code } = req.body;
            const normalizedEmail = email?.trim().toLowerCase();
            const normalizedCode = typeof code === 'string' || typeof code === 'number'
                ? String(code).trim()
                : '';

            if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            if (!RESET_CODE_REGEX.test(normalizedCode)) {
                return res.status(400).json({ message: 'Código inválido ou expirado.' });
            }

            const match = await findValidPasswordReset(normalizedEmail, normalizedCode);
            if (!match) {
                return res.status(400).json({ message: 'Código inválido ou expirado.' });
            }

            return res.status(200).json({ data: { valid: true } });
        } catch (error) {
            next(error);
        }
    },

    async resetPassword(req, res, next) {
        try {
            const { email, code, newPassword } = req.body;
            const normalizedEmail = email?.trim().toLowerCase();
            const normalizedCode = typeof code === 'string' || typeof code === 'number'
                ? String(code).trim()
                : '';

            if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
                return res.status(400).json({ message: 'Invalid email format.' });
            }

            if (!RESET_CODE_REGEX.test(normalizedCode)) {
                return res.status(400).json({ message: 'Código inválido ou expirado.' });
            }

            if (typeof newPassword !== 'string' || newPassword.length < 8) {
                return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
            }

            const match = await findValidPasswordReset(normalizedEmail, normalizedCode);
            if (!match) {
                return res.status(400).json({ message: 'Código inválido ou expirado.' });
            }

            const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);

            await match.user.update({ ds_password: hashedPassword });
            await match.reset.update({ bt_used: true });

            return res.status(200).json({ message: 'Senha redefinida com sucesso.' });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = userController;
