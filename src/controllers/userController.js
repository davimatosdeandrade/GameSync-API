const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User } = require('../models');

const SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
                where: { ds_email: normalizedEmail, dt_deletedAt: null },
                attributes: ['id_user', 'nm_name', 'ds_email', 'ds_password', 'vl_accessLevel', 'bt_active'],
            });

            const isPasswordValid = user && typeof password === 'string'
                ? await bcrypt.compare(password, user.ds_password)
                : false;

            if (!user || !isPasswordValid) {
                return res.status(401).json({ message: 'Invalid email or password.' });
            }

            if (!user.bt_active) {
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
                token: token,
            };

            return res.status(200).json({ data: formatted });
        } catch (error) {
            next(error);
        }
    },
};

module.exports = userController;
