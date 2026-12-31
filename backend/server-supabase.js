require('dotenv').config({
    path: require('path').join(__dirname, '.env')
});

const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();

// ==================== CONFIGURATION ====================

const PORT = Number(process.env.PORT || process.env.SUPABASE_TEST_PORT || 3001);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

const PAYSTACK_ENABLED = process.env.PAYSTACK_ENABLED === 'true';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';

const VIP_DURATION_DAYS = 60;
const VIP_PRICE_USD_CENTS = 1500;

const DEFAULT_FRONTEND_URL = 'https://global-connect-tan.vercel.app';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

if (
    !SUPABASE_URL ||
    !SUPABASE_ANON_KEY ||
    !SUPABASE_SERVICE_ROLE_KEY
) {
    throw new Error('Missing required Supabase environment variables.');
}

// ==================== SUPABASE CLIENTS ====================

const supabaseAdmin = createClient(
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false
        }
    }
);

function createPublicClient() {
    return createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        {
            auth: {
                autoRefreshToken: false,
                persistSession: false,
                detectSessionInUrl: false
            }
        }
    );
}

// Kept for compatibility with other server routes.
// Authentication routes use fresh clients to prevent session conflicts.
const supabasePublic = createPublicClient();

function createUserClient(accessToken) {
    return createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        {
            auth: {
                autoRefreshToken: false,
                persistSession: false,
                detectSessionInUrl: false
            },
            global: {
                headers: {
                    Authorization: `Bearer ${accessToken}`
                }
            }
        }
    );
}

// ==================== IMAGE UPLOAD ====================

const uploadPostImage = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        const allowedTypes = [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif'
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return callback(
                new Error('Only JPEG, PNG, WebP and GIF images are allowed.')
            );
        }

        callback(null, true);
    }
});

// ==================== CORS CONFIGURATION ====================

const configuredFrontendUrls = (
    process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL
)
    .split(',')
    .map(url => url.trim().replace(/\/+$/, ''))
    .filter(Boolean);

const allowedOrigins = [...new Set([
    DEFAULT_FRONTEND_URL,
    ...configuredFrontendUrls
])];

const frontendOrigin =
    configuredFrontendUrls[0] || DEFAULT_FRONTEND_URL;

app.use(cors({
    origin(origin, callback) {
        // Allow server-to-server requests and approved frontend origins.
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        // Reject browser access without producing a server error.
        return callback(null, false);
    },

    credentials: true,

    methods: [
        'GET',
        'POST',
        'PUT',
        'PATCH',
        'DELETE',
        'OPTIONS'
    ],

    allowedHeaders: [
        'Content-Type',
        'Authorization'
    ],

    optionsSuccessStatus: 204
}));

// Preserve the original request body for payment signature verification.
app.use(express.json({
    verify: (req, res, buffer) => {
        req.rawBody = buffer;
    }
}));

app.use(express.urlencoded({
    extended: true
}));

// ==================== AUTH MIDDLEWARE ====================

async function requireAuth(req, res, next) {
    try {
        const authorization = req.headers.authorization || '';
        const [scheme, token] = authorization.split(/\s+/);

        if (scheme?.toLowerCase() !== 'bearer' || !token) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required.'
            });
        }

        const { data, error } = await supabaseAdmin.auth.getUser(token);

        if (error || !data?.user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid or expired session.'
            });
        }

        req.user = data.user;
        req.accessToken = token;
        req.supabase = createUserClient(token);

        return next();

    } catch (error) {
        console.error('Authentication error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Authentication service is temporarily unavailable.'
        });
    }
}

function requireAdmin(req, res, next) {
    if (req.user?.app_metadata?.role !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Administrator access required.'
        });
    }

    return next();
}

// ==================== VIP / MATCH / BLOCK HELPERS ====================

async function isBlockedBetween(userA, userB) {
    const { data, error } = await supabaseAdmin
        .from('blocks')
        .select('id')
        .or(
            `and(blocker_id.eq.${userA},blocked_id.eq.${userB}),` +
            `and(blocker_id.eq.${userB},blocked_id.eq.${userA})`
        )
        .limit(1);

    if (error) throw error;

    return Boolean(data?.length);
}

async function isVipActive(userId) {
    const { data, error } = await supabaseAdmin
        .from('subscriptions')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'active')
        .gt('expires_at', new Date().toISOString())
        .limit(1);

    if (error) throw error;

    return Boolean(data?.length);
}

async function hasAcceptedMatch(userA, userB) {
    const { data, error } = await supabaseAdmin
        .from('matches')
        .select('id')
        .or(
            `and(user_one.eq.${userA},user_two.eq.${userB}),` +
            `and(user_one.eq.${userB},user_two.eq.${userA})`
        )
        .limit(1);

    if (error) throw error;

    return Boolean(data?.length);
}

async function canMessageMember(senderId, recipientId) {
    if (senderId === recipientId) {
        return {
            allowed: false,
            status: 400,
            message: 'You cannot message yourself.'
        };
    }

    if (await isBlockedBetween(senderId, recipientId)) {
        return {
            allowed: false,
            status: 403,
            message: 'Messaging is unavailable between these members.'
        };
    }

    if (await isVipActive(senderId)) {
        return { allowed: true };
    }

    if (await hasAcceptedMatch(senderId, recipientId)) {
        return { allowed: true };
    }

    return {
        allowed: false,
        status: 403,
        message: 'Upgrade to VIP or match with this member before messaging.'
    };
}

// Synchronize membership with active subscriptions.
async function syncUserVipMembership(userId) {
    const nowIso = new Date().toISOString();

    const { data: activeSubs, error } = await supabaseAdmin
        .from('subscriptions')
        .select('id, source, expires_at')
        .eq('user_id', userId)
        .eq('status', 'active')
        .gt('expires_at', nowIso)
        .order('expires_at', { ascending: false });

    if (error) throw error;

    const subscriptions = activeSubs || [];
    const isVip = subscriptions.length > 0;
    const latestExpiry = isVip
        ? subscriptions[0].expires_at
        : null;

    const sources = [
        ...new Set(
            subscriptions.map(subscription => subscription.source)
        )
    ];

    const { error: updateError } = await supabaseAdmin
        .from('profiles')
        .update({
            membership: isVip ? 'VIP' : 'Free',
            updated_at: nowIso
        })
        .eq('id', userId);

    if (updateError) throw updateError;

    return {
        isVip,
        membership: isVip ? 'VIP' : 'Free',
        expiresAt: latestExpiry,
        sources
    };
}

// ==================== AUTH ROUTES ====================

// Register a new member.
app.post('/api/auth/register', async (req, res) => {
    try {
        const fullName = String(req.body?.full_name || '').trim();
        const email = String(req.body?.email || '')
            .trim()
            .toLowerCase();

        const password = String(req.body?.password || '');

        const ageValue = String(req.body?.age ?? '').trim();
        const age = ageValue ? Number(ageValue) : null;

        const gender = String(req.body?.gender || '').trim();
        const lookingFor = String(req.body?.looking_for || '').trim();
        const country = String(req.body?.country || '').trim();
        const whatsapp = String(req.body?.whatsapp || '').trim();
        const occupation = String(req.body?.occupation || '').trim();
        const bio = String(req.body?.bio || '').trim();

        if (!fullName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Full name, email and password are required.'
            });
        }

        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid email address.'
            });
        }

        if (password.length < 8 || password.length > 72) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain between 8 and 72 characters.'
            });
        }

        if (
            age !== null &&
            (!Number.isInteger(age) || age < 18 || age > 120)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Age must be a whole number between 18 and 120.'
            });
        }

        const allowedLookingFor = [
            'Man',
            'Woman',
            'Man to Man',
            'Woman to Woman'
        ];

        if (
            lookingFor &&
            !allowedLookingFor.includes(lookingFor)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid Looking For option.'
            });
        }

        if (
            fullName.length > 100 ||
            gender.length > 30 ||
            country.length > 100 ||
            whatsapp.length > 30 ||
            occupation.length > 100 ||
            bio.length > 500
        ) {
            return res.status(400).json({
                success: false,
                message: 'One or more profile fields exceed the allowed length.'
            });
        }

        const authClient = createPublicClient();

        const { data, error } = await authClient.auth.signUp({
            email,
            password,

            options: {
                data: {
                    full_name: fullName,
                    age,
                    gender: gender || null,
                    looking_for: lookingFor || null,
                    country: country || null,
                    whatsapp: whatsapp || null,
                    occupation: occupation || null,
                    bio: bio || null
                }
            }
        });

        if (error) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(201).json({
            success: true,

            message: data.session
                ? 'Registration successful.'
                : 'Check your email to confirm your account.',

            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error('Registration error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Registration could not be completed.'
        });
    }
});

// Verify signup email code.
app.post('/api/auth/verify-signup-code', async (req, res) => {
    try {
        const email = String(req.body?.email || '')
            .trim()
            .toLowerCase();

        const token = String(req.body?.code || '').trim();

        if (!email || !/^\d{6,8}$/.test(token)) {
            return res.status(400).json({
                success: false,
                message: 'Enter your email and a valid verification code.'
            });
        }

        const authClient = createPublicClient();

        const { data, error } = await authClient.auth.verifyOtp({
            email,
            token,
            type: 'signup'
        });

        if (error) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.json({
            success: true,
            message: 'Email verified successfully.',
            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error('Signup verification error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to verify email right now.'
        });
    }
});

// Login.
app.post('/api/auth/login', async (req, res) => {
    try {
        const email = String(req.body?.email || '')
            .trim()
            .toLowerCase();

        const password = String(req.body?.password || '');

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email and password are required.'
            });
        }

        const authClient = createPublicClient();

        const { data, error } =
            await authClient.auth.signInWithPassword({
                email,
                password
            });

        if (error || !data?.session) {
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials or email confirmation required.'
            });
        }

        return res.json({
            success: true,
            message: 'Login successful.',
            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error('Login error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Login could not be completed.'
        });
    }
});


// Refresh an expired access token using the stored refresh token.
app.post('/api/auth/refresh', async (req, res) => {
    try {
        const refreshToken = String(
            req.body?.refresh_token || ''
        ).trim();

        if (!refreshToken) {
            return res.status(400).json({
                success: false,
                message: 'Refresh token is required.'
            });
        }

        const authClient = createPublicClient();

        const { data, error } =
            await authClient.auth.refreshSession({
                refresh_token: refreshToken
            });

        if (error || !data?.session || !data?.user) {
            return res.status(401).json({
                success: false,
                message: 'Session expired. Please log in again.'
            });
        }

        return res.json({
            success: true,
            message: 'Session refreshed successfully.',
            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error('Session refresh error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Could not refresh the session.'
        });
    }
});


// Logout.
app.post('/api/auth/logout', requireAuth, async (req, res) => {
    try {
        const { error } = await supabaseAdmin.auth.admin.signOut(
            req.accessToken,
            'local'
        );

        if (error) {
            return res.status(400).json({
                success: false,
                message: 'Could not end this session.'
            });
        }

        return res.json({
            success: true,
            message: 'Logged out successfully.'
        });

    } catch (error) {
        console.error('Logout error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Logout could not be completed.'
        });
    }
});

// Request password reset.
app.post('/api/auth/forgot-password', async (req, res) => {
    try {
        const email = String(req.body?.email || '')
            .trim()
            .toLowerCase();

        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        const redirectTo =
            process.env.RESET_PASSWORD_REDIRECT_URL ||
            `${frontendOrigin}/new-password.html`;

        const authClient = createPublicClient();

        const { error } =
            await authClient.auth.resetPasswordForEmail(
                email,
                { redirectTo }
            );

        if (error) {
            console.error('Password reset error:', error.message);
        }

        // Avoid revealing whether an email is registered.
        return res.json({
            success: true,
            message: 'If an account exists, a verification code will be sent. Check your inbox or Spam/Junk folder.'
        });

    } catch (error) {
        console.error('Forgot-password error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Password-reset request could not be processed.'
        });
    }
});

// Verify password-reset recovery code.
app.post('/api/auth/verify-reset-code', async (req, res) => {
    try {
        const email = String(req.body?.email || '')
            .trim()
            .toLowerCase();

        const token = String(req.body?.token || '').trim();

        if (!email || !token) {
            return res.status(400).json({
                success: false,
                message: 'Email and verification code are required.'
            });
        }

        const authClient = createPublicClient();

        const { data, error } = await authClient.auth.verifyOtp({
            email,
            token,
            type: 'recovery'
        });

        if (error || !data?.session?.access_token) {
            return res.status(400).json({
                success: false,
                message: 'Invalid or expired verification code.'
            });
        }

        return res.json({
            success: true,
            message: 'Code verified successfully.',
            access_token: data.session.access_token
        });

    } catch (error) {
        console.error('Recovery verification error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to verify the code.'
        });
    }
});

// ==================== ADMIN PROVISIONING ====================

async function provisionAdminAccount() {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
        throw new Error(
            'ADMIN_EMAIL or ADMIN_PASSWORD is missing from backend environment variables.'
        );
    }

    if (ADMIN_PASSWORD.length < 12) {
        throw new Error(
            'Administrator password must contain at least 12 characters.'
        );
    }

    let adminUser = null;
    let page = 1;
    const perPage = 1000;

    while (true) {
        const { data, error } =
            await supabaseAdmin.auth.admin.listUsers({
                page,
                perPage
            });

        if (error) throw error;

        adminUser = data.users.find(
            user => user.email?.toLowerCase() === ADMIN_EMAIL
        );

        if (adminUser || data.users.length < perPage) {
            break;
        }

        page++;
    }

    if (!adminUser) {
        const { data, error } =
            await supabaseAdmin.auth.admin.createUser({
                email: ADMIN_EMAIL,
                password: ADMIN_PASSWORD,
                email_confirm: true,

                app_metadata: {
                    role: 'admin'
                },

                user_metadata: {
                    full_name: 'Platform Administrator'
                }
            });

        if (error) throw error;

        adminUser = data.user;

        console.log('Administrator account created.');

    } else if (adminUser.app_metadata?.role !== 'admin') {
        const { data, error } =
            await supabaseAdmin.auth.admin.updateUserById(
                adminUser.id,
                {
                    app_metadata: {
                        ...(adminUser.app_metadata || {}),
                        role: 'admin'
                    }
                }
            );

        if (error) throw error;

        adminUser = data.user;

        console.log('Administrator role synchronized.');
    }

    console.log('Administrator provisioning completed.');

    return adminUser;
}

// ==================== PASSWORD UPDATE ====================

app.post('/api/auth/update-password', requireAuth, async (req, res) => {
    try {
        const password = String(req.body?.password || '');

        if (password.length < 8 || password.length > 72) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain between 8 and 72 characters.'
            });
        }

        const response = await fetch(
            `${SUPABASE_URL}/auth/v1/user`,
            {
                method: 'PUT',
                headers: {
                    apikey: SUPABASE_ANON_KEY,
                    Authorization: `Bearer ${req.accessToken}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ password })
            }
        );

        const error = !response.ok;

        if (error) {
            return res.status(400).json({
                success: false,
                message: 'Password could not be updated.'
            });
        }

        return res.json({
            success: true,
            message: 'Password updated successfully.'
        });

    } catch (error) {
        console.error('Password update error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Password update could not be completed.'
        });
    }
});

// ==================== HEALTH CHECK ====================

app.get('/api/health', (req, res) => {
    return res.json({
        success: true,
        message: 'Global Love Connect Supabase server is running.',
        databaseConfigured: Boolean(
            SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
        ),
        authenticationConfigured: Boolean(SUPABASE_ANON_KEY),
        paystackEnabled: PAYSTACK_ENABLED
    });
});

// ==================== PROFILE ROUTES ====================

app.get('/api/auth/me', requireAuth, async (req, res) => {
    try {
        const { data: profile, error } = await req.supabase
            .from('profiles')
            .select(`
                id,
                full_name,
                email,
                age,
                gender,
                country,
                whatsapp,
                occupation,
                bio,
                interests,
                looking_for,
                profile_picture,
                membership,
                verification_status,
                account_status,
                passport_number,
                passport_verified,
                passport_issued_at,
                achievements,
                last_seen,
                created_at,
                updated_at
            `)
            .eq('id', req.user.id)
            .maybeSingle();

        if (error) {
            console.error('Profile lookup error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Could not load your profile.'
            });
        }

        if (!profile) {
            return res.status(404).json({
                success: false,
                message: 'Member profile not found.'
            });
        }

        return res.json({
            success: true,

            isAdmin:
                req.user.app_metadata?.role === 'admin',

            user: {
                ...profile,
                id: req.user.id,
                email: req.user.email
            }
        });

    } catch (error) {
        console.error('Profile error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Server error.'
        });
    }
});

// ==================== DIGITAL PASSPORT ROUTES ====================

// Issue passports only to administrator-verified members.
app.post('/api/passport/issue', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;

        const { data: profile, error: profileError } =
            await supabaseAdmin
                .from('profiles')
                .select(`
                    id,
                    verification_status,
                    passport_number,
                    passport_verified,
                    passport_issued_at
                `)
                .eq('id', userId)
                .maybeSingle();

        if (profileError) {
            console.error(
                'Passport profile lookup error:',
                profileError.message
            );

            return res.status(500).json({
                success: false,
                message: 'Could not check your passport eligibility.'
            });
        }

        if (!profile) {
            return res.status(404).json({
                success: false,
                message: 'Member profile not found.'
            });
        }

        if (String(profile.verification_status || '').trim().toLowerCase() !== 'verified') {
            return res.status(403).json({
                success: false,
                message: 'Your profile must be verified by an administrator before a passport can be issued.'
            });
        }

        let passportNumber = profile.passport_number;
        let passportIssuedAt = profile.passport_issued_at;
        let passportVerified =
            profile.passport_verified === true;

        if (!passportNumber || !passportIssuedAt) {
            const candidateNumber =
                passportNumber ||
                `GC-${crypto.randomBytes(6)
                    .toString('hex')
                    .toUpperCase()}`;

            const candidateIssuedAt =
                passportIssuedAt || new Date().toISOString();

            let query = supabaseAdmin
                .from('profiles')
                .update({
                    passport_number: candidateNumber,
                    passport_verified: true,
                    passport_issued_at: candidateIssuedAt
                })
                .eq('id', userId)
                .eq(
                    'verification_status',
                    profile.verification_status
                );

            query = passportNumber
                ? query.eq('passport_number', passportNumber)
                : query.is('passport_number', null);

            query = passportIssuedAt
                ? query.eq('passport_issued_at', passportIssuedAt)
                : query.is('passport_issued_at', null);

            const { data: updatedProfile, error: updateError } =
                await query
                    .select(`
                        passport_number,
                        passport_verified,
                        passport_issued_at
                    `)
                    .maybeSingle();

            if (updateError) {
                console.error(
                    'Passport issuance error:',
                    updateError.message
                );

                return res.status(500).json({
                    success: false,
                    message: 'Could not issue your passport. Please try again.'
                });
            }

            if (updatedProfile) {
                passportNumber =
                    updatedProfile.passport_number;

                passportIssuedAt =
                    updatedProfile.passport_issued_at;

                passportVerified =
                    updatedProfile.passport_verified === true;

            } else {
                const { data: existingProfile, error: rereadError } =
                    await supabaseAdmin
                        .from('profiles')
                        .select(`
                            verification_status,
                            passport_number,
                            passport_verified,
                            passport_issued_at
                        `)
                        .eq('id', userId)
                        .maybeSingle();

                if (
                    rereadError ||
                    !existingProfile?.passport_number ||
                    !existingProfile?.passport_issued_at ||
                    String(existingProfile.verification_status || '').trim().toLowerCase() !== 'verified'
                ) {
                    return res.status(409).json({
                        success: false,
                        message: 'Passport eligibility changed. Please try again.'
                    });
                }

                passportNumber =
                    existingProfile.passport_number;

                passportIssuedAt =
                    existingProfile.passport_issued_at;

                passportVerified =
                    existingProfile.passport_verified === true;
            }
        }

        // Do not restore passport verification after admin revocation.
        if (!passportVerified) {
            return res.status(403).json({
                success: false,
                message: 'Your passport is currently not verified. Please contact an administrator.'
            });
        }

        const verificationUrl =
            `${frontendOrigin}/passport-verify.html?passport=` +
            encodeURIComponent(passportNumber);

        return res.json({
            success: true,
            message: 'Your digital passport is ready.',
            passportNumber,
            passportVerified,
            passportIssuedAt,
            verificationUrl
        });

    } catch (error) {
        console.error('Passport issuance error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Server error while issuing your passport.'
        });
    }
});

// Public passport verification.
app.get('/api/passport/:passportNumber', async (req, res) => {
    try {
        const passportNumber =
            String(req.params.passportNumber || '')
                .trim()
                .toUpperCase();

        if (!/^GC-[A-F0-9]{12}$/.test(passportNumber)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid passport number.'
            });
        }

        const { data: profile, error } =
            await supabaseAdmin
                .from('profiles')
                .select(`
                    full_name,
                    country,
                    profile_picture,
                    membership,
                    verification_status,
                    passport_number,
                    passport_verified,
                    passport_issued_at
                `)
                .eq('passport_number', passportNumber)
                .maybeSingle();

        if (error) {
            console.error(
                'Public passport lookup error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Passport verification is temporarily unavailable.'
            });
        }

        if (!profile || !profile.passport_issued_at) {
            return res.status(404).json({
                success: false,
                message: 'Passport not found.'
            });
        }

        const isVerified =
            profile.passport_verified === true &&
            String(profile.verification_status || '').trim().toLowerCase() === 'verified';

        return res.json({
            success: true,

            fullName:
                profile.full_name || 'Global Connect Member',

            country:
                profile.country || 'Not provided',

            profilePicture:
                profile.profile_picture || '',

            membership:
                profile.membership || 'Free',

            passportNumber:
                profile.passport_number,

            passportIssuedAt:
                profile.passport_issued_at,

            passportVerified:
                isVerified,

            verificationStatus:
                isVerified ? 'Verified' : 'Not verified'
        });

    } catch (error) {
        console.error(
            'Public passport verification error:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Server error during passport verification.'
        });
    }
});

// ==================== PUBLIC MEMBER PROFILE ====================

app.get('/api/profile/:id', requireAuth, async (req, res) => {
    try {
        const profileId =
            String(req.params.id || '').trim();

        if (!UUID_RE.test(profileId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid profile ID.'
            });
        }

        const { data: profile, error } =
            await req.supabase
                .from('profiles')
                .select(`
                    id,
                    full_name,
                    age,
                    gender,
                    country,
                    occupation,
                    bio,
                    interests,
                    looking_for,
                    profile_picture,
                    membership,
                    verification_status,
                    last_seen,
                    created_at
                `)
                .eq('id', profileId)
                .maybeSingle();

        if (error) {
            console.error(
                'Public profile lookup error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Could not load this profile.'
            });
        }

        if (!profile) {
            return res.status(404).json({
                success: false,
                message: 'Profile not found.'
            });
        }

        return res.json({
            success: true,

            _id: profile.id,
            id: profile.id,

            fullName:
                profile.full_name || 'Member',

            age: profile.age,
            gender: profile.gender,
            country: profile.country,
            occupation: profile.occupation,
            bio: profile.bio,
            interests: profile.interests,
            lookingFor: profile.looking_for,
            profilePicture: profile.profile_picture,
            membership: profile.membership,
            verificationStatus:
                profile.verification_status,
            lastSeen: profile.last_seen,
            createdAt: profile.created_at
        });

    } catch (error) {
        console.error(
            'Public profile error:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Server error while loading profile.'
        });
    }
});

app.put('/api/profile', requireAuth, async (req, res) => {
    try {
        const body = req.body || {};
        const updates = {};

        const allowedFields = {
            full_name: 'fullName',
            age: 'age',
            gender: 'gender',
            country: 'country',
            whatsapp: 'whatsapp',
            occupation: 'occupation',
            bio: 'bio',
            interests: 'interests',
            looking_for: 'lookingFor'
        };

        const limits = {
            full_name: 100,
            gender: 30,
            country: 100,
            whatsapp: 30,
            occupation: 100,
            bio: 500,
            interests: 500,
            looking_for: 300
        };

        for (const [column, camelCase] of Object.entries(allowedFields)) {
            const value = body[column] !== undefined
                ? body[column]
                : body[camelCase];

            if (value === undefined) continue;

            if (column === 'age') {
                if (value === '' || value === null) {
                    updates.age = null;
                } else {
                    const age = Number(value);

                    if (
                        !Number.isInteger(age) ||
                        age < 18 ||
                        age > 120
                    ) {
                        return res.status(400).json({
                            success: false,
                            message: 'Age must be between 18 and 120.'
                        });
                    }

                    updates.age = age;
                }

                continue;
            }

            if (typeof value !== 'string') {
                return res.status(400).json({
                    success: false,
                    message: `Invalid value for ${column}.`
                });
            }

            const cleaned = value.trim();

            if (cleaned.length > limits[column]) {
                return res.status(400).json({
                    success: false,
                    message: `${column} is too long.`
                });
            }

            updates[column] = cleaned;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No profile changes were provided.'
            });
        }

        if (
            updates.full_name !== undefined &&
            !updates.full_name
        ) {
            return res.status(400).json({
                success: false,
                message: 'Full name cannot be empty.'
            });
        }

        updates.updated_at = new Date().toISOString();

        const { data: profile, error } = await req.supabase
            .from('profiles')
            .update(updates)
            .eq('id', req.user.id)
            .select(`
                id,
                full_name,
                age,
                gender,
                country,
                whatsapp,
                occupation,
                bio,
                interests,
                looking_for,
                profile_picture,
                updated_at
            `)
            .single();

        if (error) throw error;

        return res.json({
            success: true,
            message: 'Profile updated successfully.',
            user: profile
        });

    } catch (error) {
        console.error('Profile update error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update your profile.'
        });
    }
});

// ==================== PROFILE PHOTO GALLERY ====================

// Upload an additional profile photo.
app.post(
    '/api/profile/photos',
    requireAuth,

    (req, res, next) => {
        uploadPostImage.single('image')(
            req,
            res,
            error => {
                if (error) {
                    const status =
                        error.code === 'LIMIT_FILE_SIZE'
                            ? 413
                            : 400;

                    return res.status(status).json({
                        success: false,
                        message:
                            error.message ||
                            'Invalid image upload.'
                    });
                }

                return next();
            }
        );
    },

    async (req, res) => {
        let uploadedPath = null;
        let photoCreated = false;

        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select a photo to upload.'
                });
            }

            const extensions = {
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'image/webp': 'webp',
                'image/gif': 'gif'
            };

            const extension =
                extensions[req.file.mimetype];

            if (!extension) {
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported image format.'
                });
            }

            const userId = req.user.id;

            uploadedPath =
                `${userId}/${crypto.randomUUID()}.${extension}`;

            const { error: uploadError } =
                await supabaseAdmin.storage
                    .from('profile-photos')
                    .upload(
                        uploadedPath,
                        req.file.buffer,
                        {
                            contentType: req.file.mimetype,
                            upsert: false
                        }
                    );

            if (uploadError) throw uploadError;

            const { data: publicData } =
                supabaseAdmin.storage
                    .from('profile-photos')
                    .getPublicUrl(uploadedPath);

            const imageUrl = publicData.publicUrl;

            const { data: photo, error: insertError } =
                await supabaseAdmin
                    .from('profile_photos')
                    .insert({
                        user_id: userId,
                        storage_path: uploadedPath,
                        image_url: imageUrl
                    })
                    .select(`
                        id,
                        user_id,
                        image_url,
                        created_at
                    `)
                    .single();

            if (insertError) throw insertError;

            photoCreated = true;

            // Set the first photo as primary without overwriting
            // another request that has already selected a photo.
            const { error: primaryError } =
                await supabaseAdmin
                    .from('profiles')
                    .update({
                        profile_picture: imageUrl,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', userId)
                    .is('profile_picture', null);

            if (primaryError) {
                console.error(
                    'Automatic primary photo error:',
                    primaryError.message
                );
            }

            return res.status(201).json({
                success: true,
                message: 'Photo uploaded successfully.',
                photo
            });

        } catch (error) {
            console.error(
                'Profile photo upload error:',
                error.message
            );

            // Only remove the uploaded file if no gallery
            // database record was successfully created.
            if (uploadedPath && !photoCreated) {
                const { error: cleanupError } =
                    await supabaseAdmin.storage
                        .from('profile-photos')
                        .remove([uploadedPath]);

                if (cleanupError) {
                    console.error(
                        'Photo upload cleanup error:',
                        cleanupError.message
                    );
                }
            }

            return res.status(500).json({
                success: false,
                message: 'Unable to upload your photo.'
            });
        }
    }
);

// Get a member's gallery.
app.get(
    '/api/profile/photos/:userId',
    requireAuth,

    async (req, res) => {
        try {
            const userId =
                String(req.params.userId || '').trim();

            if (!UUID_RE.test(userId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid member ID.'
                });
            }

            if (
                userId !== req.user.id &&
                await isBlockedBetween(req.user.id, userId)
            ) {
                return res.status(404).json({
                    success: false,
                    message: 'Member profile not found.'
                });
            }

            const { data: profile, error: profileError } =
                await supabaseAdmin
                    .from('profiles')
                    .select('id, account_status')
                    .eq('id', userId)
                    .maybeSingle();

            if (profileError) throw profileError;

            if (
                !profile ||
                (
                    String(profile.account_status).toLowerCase() !== 'active' &&
                    userId !== req.user.id
                )
            ) {
                return res.status(404).json({
                    success: false,
                    message: 'Member profile not found.'
                });
            }

            const { data: photos, error } =
                await supabaseAdmin
                    .from('profile_photos')
                    .select(`
                        id,
                        user_id,
                        image_url,
                        created_at
                    `)
                    .eq('user_id', userId)
                    .order(
                        'created_at',
                        { ascending: false }
                    );

            if (error) throw error;

            return res.json({
                success: true,
                photos: photos || []
            });

        } catch (error) {
            console.error(
                'Load profile photos error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to load profile photos.'
            });
        }
    }
);

// Delete a photo belonging to the authenticated member.
app.delete(
    '/api/profile/photos/:photoId',
    requireAuth,

    async (req, res) => {
        try {
            const photoId =
                String(req.params.photoId || '').trim();

            const userId = req.user.id;

            if (!UUID_RE.test(photoId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid photo ID.'
                });
            }

            const { data: photo, error: photoError } =
                await supabaseAdmin
                    .from('profile_photos')
                    .select(`
                        id,
                        user_id,
                        storage_path,
                        image_url
                    `)
                    .eq('id', photoId)
                    .eq('user_id', userId)
                    .maybeSingle();

            if (photoError) throw photoError;

            if (!photo) {
                return res.status(404).json({
                    success: false,
                    message: 'Photo not found.'
                });
            }

            // Clear this photo as primary only if it is
            // still the currently selected primary photo.
            const { data: clearedProfile, error: clearError } =
                await supabaseAdmin
                    .from('profiles')
                    .update({
                        profile_picture: null,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', userId)
                    .eq('profile_picture', photo.image_url)
                    .select('id')
                    .maybeSingle();

            if (clearError) throw clearError;

            const { error: deleteError } =
                await supabaseAdmin
                    .from('profile_photos')
                    .delete()
                    .eq('id', photoId)
                    .eq('user_id', userId);

            if (deleteError) throw deleteError;

            // Restore a remaining gallery photo only if
            // no other request has selected a primary photo.
            if (clearedProfile) {
                const {
                    data: remainingPhotos,
                    error: remainingError
                } = await supabaseAdmin
                    .from('profile_photos')
                    .select('image_url')
                    .eq('user_id', userId)
                    .order(
                        'created_at',
                        { ascending: false }
                    )
                    .limit(1);

                if (remainingError) {
                    console.error(
                        'Remaining photo lookup error:',
                        remainingError.message
                    );
                } else if (remainingPhotos?.length) {
                    const { error: updateError } =
                        await supabaseAdmin
                            .from('profiles')
                            .update({
                                profile_picture:
                                    remainingPhotos[0].image_url,

                                updated_at:
                                    new Date().toISOString()
                            })
                            .eq('id', userId)
                            .is('profile_picture', null);

                    if (updateError) {
                        console.error(
                            'Replacement primary photo error:',
                            updateError.message
                        );
                    }
                }
            }

            const { error: storageError } =
                await supabaseAdmin.storage
                    .from('profile-photos')
                    .remove([photo.storage_path]);

            if (storageError) {
                console.error(
                    'Deleted photo storage cleanup error:',
                    storageError.message
                );
            }

            return res.json({
                success: true,
                message: 'Photo deleted successfully.'
            });

        } catch (error) {
            console.error(
                'Delete profile photo error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to delete this photo.'
            });
        }
    }
);

// Set a gallery photo as the main profile picture.
app.put(
    '/api/profile/photos/:photoId/primary',
    requireAuth,

    async (req, res) => {
        try {
            const photoId =
                String(req.params.photoId || '').trim();

            const userId = req.user.id;

            if (!UUID_RE.test(photoId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid photo ID.'
                });
            }

            const { data: photo, error: photoError } =
                await supabaseAdmin
                    .from('profile_photos')
                    .select('id, image_url')
                    .eq('id', photoId)
                    .eq('user_id', userId)
                    .maybeSingle();

            if (photoError) throw photoError;

            if (!photo) {
                return res.status(404).json({
                    success: false,
                    message: 'Photo not found in your gallery.'
                });
            }

            const { error: updateError } =
                await supabaseAdmin
                    .from('profiles')
                    .update({
                        profile_picture: photo.image_url,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', userId);

            if (updateError) throw updateError;

            return res.json({
                success: true,
                message: 'Main profile photo updated.',
                profilePicture: photo.image_url
            });

        } catch (error) {
            console.error(
                'Set primary profile photo error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to update your main photo.'
            });
        }
    }
);

// ==================== DISCOVER MEMBERS ====================

app.get('/api/discover', requireAuth, async (req, res) => {
    try {
        // 1. Load the current member's preferences.

        const { data: currentProfile, error: profileError } =
            await req.supabase
                .from('profiles')
                .select('gender, looking_for')
                .eq('id', req.user.id)
                .maybeSingle();

        if (profileError) throw profileError;

        if (!currentProfile) {
            return res.status(404).json({
                success: false,
                message: 'Your profile could not be found.'
            });
        }

        // 2. Validate frontend filters.

        const requestedGender =
            String(req.query.gender || '')
                .trim()
                .toLowerCase();

        const country =
            String(req.query.country || '').trim();

        const minAgeValue = req.query.minAge;
        const maxAgeValue = req.query.maxAge;

        let minAge = null;
        let maxAge = null;

        if (
            minAgeValue !== undefined &&
            minAgeValue !== ''
        ) {
            minAge = Number(minAgeValue);

            if (
                !Number.isInteger(minAge) ||
                minAge < 18 ||
                minAge > 120
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Minimum age must be between 18 and 120.'
                });
            }
        }

        if (
            maxAgeValue !== undefined &&
            maxAgeValue !== ''
        ) {
            maxAge = Number(maxAgeValue);

            if (
                !Number.isInteger(maxAge) ||
                maxAge < 18 ||
                maxAge > 120
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Maximum age must be between 18 and 120.'
                });
            }
        }

        if (
            minAge !== null &&
            maxAge !== null &&
            minAge > maxAge
        ) {
            return res.status(400).json({
                success: false,
                message: 'Minimum age cannot be greater than maximum age.'
            });
        }

        if (country.length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Invalid country filter.'
            });
        }

        // 3. Determine the preferred gender.

        let targetGender = null;

        if (requestedGender) {
            if (
                ['men', 'male', 'man']
                    .includes(requestedGender)
            ) {
                targetGender = 'Male';

            } else if (
                ['women', 'female', 'woman']
                    .includes(requestedGender)
            ) {
                targetGender = 'Female';

            } else if (
                !['everyone', 'all']
                    .includes(requestedGender)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid gender filter.'
                });
            }

        } else {
            const preference =
                String(currentProfile.looking_for || '')
                    .trim()
                    .toLowerCase();

            if (['man', 'man to man'].includes(preference)) {
                targetGender = 'Male';

            } else if (
                ['woman', 'woman to woman']
                    .includes(preference)
            ) {
                targetGender = 'Female';

            } else {
                // Compatibility fallback for existing profiles.
                const memberGender =
                    String(currentProfile.gender || '')
                        .trim()
                        .toLowerCase();

                if (['male', 'man'].includes(memberGender)) {
                    targetGender = 'Female';

                } else if (
                    ['female', 'woman']
                        .includes(memberGender)
                ) {
                    targetGender = 'Male';
                }
            }
        }

        // 4. Exclude members blocked in either direction.

        const { data: blocks, error: blocksError } =
            await supabaseAdmin
                .from('blocks')
                .select('blocker_id, blocked_id')
                .or(
                    `blocker_id.eq.${req.user.id},` +
                    `blocked_id.eq.${req.user.id}`
                );

        if (blocksError) throw blocksError;

        const blockedIds = new Set();

        for (const block of blocks || []) {
            if (block.blocker_id === req.user.id) {
                blockedIds.add(block.blocked_id);
            } else {
                blockedIds.add(block.blocker_id);
            }
        }

        // 5. Build the discover query.

        let query = req.supabase
            .from('profiles')
            .select(`
                id,
                full_name,
                age,
                gender,
                country,
                occupation,
                bio,
                interests,
                looking_for,
                profile_picture,
                membership,
                verification_status,
                last_seen,
                created_at
            `)
            .eq('account_status', 'active')
            .neq('id', req.user.id);

        if (blockedIds.size > 0) {
            query = query.not(
                'id',
                'in',
                `(${Array.from(blockedIds).join(',')})`
            );
        }

        if (targetGender) {
            query = query.eq('gender', targetGender);
        }

        if (country) {
            query = query.eq('country', country);
        }

        if (minAge !== null) {
            query = query.gte('age', minAge);
        }

        if (maxAge !== null) {
            query = query.lte('age', maxAge);
        }

        const { data: profiles, error } = await query
            .order('created_at', { ascending: false })
            .limit(60);

        if (error) throw error;

        // 6. Load gallery photos in one database query.

        const userIds =
            (profiles || []).map(profile => profile.id);

        const photosByUser = Object.create(null);

        if (userIds.length > 0) {
            const { data: photos, error: photosError } =
                await supabaseAdmin
                    .from('profile_photos')
                    .select(`
                        id,
                        user_id,
                        image_url,
                        created_at
                    `)
                    .in('user_id', userIds)
                    .order(
                        'created_at',
                        { ascending: false }
                    );

            if (photosError) throw photosError;

            for (const photo of photos || []) {
                if (!photosByUser[photo.user_id]) {
                    photosByUser[photo.user_id] = [];
                }

                photosByUser[photo.user_id].push({
                    id: photo.id,
                    image_url: photo.image_url,
                    created_at: photo.created_at
                });
            }
        }

        const usersWithPhotos =
            (profiles || []).map(profile => ({
                ...profile,
                photos: photosByUser[profile.id] || []
            }));

        return res.json({
            success: true,
            users: usersWithPhotos,

            filters: {
                gender: targetGender || 'Everyone',
                country: country || null,
                minAge,
                maxAge
            }
        });

    } catch (error) {
        console.error('Discover error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load people right now.'
        });
    }
});

// ==================== MATCH REQUESTS ====================

// Load the authenticated member's match requests.
app.get(
    '/api/my-matches/:userId',
    requireAuth,

    async (req, res) => {
        try {
            const userId = req.user.id;

            if (req.params.userId !== userId) {
                return res.status(403).json({
                    success: false,
                    message: 'You cannot access another member’s matches.'
                });
            }

            const { data: requests, error: requestsError } =
                await req.supabase
                    .from('match_requests')
                    .select(`
                        id,
                        sender_id,
                        receiver_id,
                        status,
                        created_at,
                        updated_at
                    `)
                    .or(
                        `sender_id.eq.${userId},` +
                        `receiver_id.eq.${userId}`
                    )
                    .order(
                        'created_at',
                        { ascending: false }
                    );

            if (requestsError) throw requestsError;

            if (!requests?.length) {
                return res.json([]);
            }

            const profileIds = [
                ...new Set(
                    requests.flatMap(request => [
                        request.sender_id,
                        request.receiver_id
                    ])
                )
            ];

            const { data: profiles, error: profilesError } =
                await req.supabase
                    .from('profiles')
                    .select(`
                        id,
                        full_name,
                        age,
                        country,
                        occupation,
                        interests,
                        profile_picture,
                        membership
                    `)
                    .in('id', profileIds);

            if (profilesError) throw profilesError;

            const profileMap = new Map(
                (profiles || []).map(profile => [
                    profile.id,
                    {
                        _id: profile.id,

                        fullName:
                            profile.full_name || 'Member',

                        age: profile.age,
                        country: profile.country,
                        occupation: profile.occupation,
                        interests: profile.interests,

                        hobbies: profile.interests,
                        interest: profile.interests,

                        profilePicture:
                            profile.profile_picture,

                        membership:
                            profile.membership || 'Free'
                    }
                ])
            );

            const statusPriority = {
                accepted: 3,
                approved: 3,
                pending: 2,
                rejected: 1,
                declined: 1
            };

            const uniqueRequests = new Map();

            for (const request of requests) {
                const otherMemberId =
                    request.sender_id === userId
                        ? request.receiver_id
                        : request.sender_id;

                if (!otherMemberId) continue;

                const existing =
                    uniqueRequests.get(otherMemberId);

                const currentPriority =
                    statusPriority[
                        String(request.status || '')
                            .toLowerCase()
                    ] || 0;

                const existingPriority = existing
                    ? statusPriority[
                        String(existing.status || '')
                            .toLowerCase()
                    ] || 0
                    : -1;

                if (
                    !existing ||
                    currentPriority > existingPriority
                ) {
                    uniqueRequests.set(
                        otherMemberId,
                        request
                    );
                }
            }

            const result =
                Array.from(uniqueRequests.values())
                    .map(request => ({
                        _id: request.id,
                        id: request.id,

                        sender_id: request.sender_id,
                        receiver_id: request.receiver_id,

                        sender:
                            profileMap.get(
                                request.sender_id
                            ) || null,

                        receiver:
                            profileMap.get(
                                request.receiver_id
                            ) || null,

                        status: request.status,
                        createdAt: request.created_at,
                        updatedAt: request.updated_at
                    }));

            return res.json(result);

        } catch (error) {
            console.error(
                'Load matches error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to load matches.'
            });
        }
    }
);

// Send a match request.
app.post('/api/match-request', requireAuth, async (req, res) => {
    try {
        const receiverId = String(
            req.body?.receiverId ||
            req.body?.receiver_id ||
            ''
        ).trim();

        if (!UUID_RE.test(receiverId)) {
            return res.status(400).json({
                success: false,
                message: 'A valid receiver ID is required.'
            });
        }

        const senderId = req.user.id;

        if (senderId === receiverId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot send a request to yourself.'
            });
        }

        // Never allow match requests between blocked members.
        if (await isBlockedBetween(senderId, receiverId)) {
            return res.status(403).json({
                success: false,
                message: 'You cannot send a request to this member.'
            });
        }

        // Check that the recipient is an active member.
        const { data: receiver, error: receiverError } =
            await supabaseAdmin
                .from('profiles')
                .select('id, account_status')
                .eq('id', receiverId)
                .maybeSingle();

        if (receiverError) throw receiverError;

        if (
            !receiver ||
            String(receiver.account_status).toLowerCase() !== 'active'
        ) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        // Check both directions to prevent duplicate
        // pending or already accepted requests.
        const { data: existingRequests, error: lookupError } =
            await req.supabase
                .from('match_requests')
                .select('id, sender_id, receiver_id, status')
                .or(
                    `and(sender_id.eq.${senderId},receiver_id.eq.${receiverId}),` +
                    `and(sender_id.eq.${receiverId},receiver_id.eq.${senderId})`
                )
                .in('status', [
                    'pending',
                    'accepted',
                    'approved'
                ])
                .limit(1);

        if (lookupError) throw lookupError;

        if (existingRequests?.length) {
            return res.status(409).json({
                success: false,
                message: 'A pending or accepted request already exists with this member.'
            });
        }

        const { data: request, error } =
            await req.supabase
                .from('match_requests')
                .insert({
                    sender_id: senderId,
                    receiver_id: receiverId,
                    status: 'pending'
                })
                .select(`
                    id,
                    sender_id,
                    receiver_id,
                    status,
                    created_at
                `)
                .single();

        if (error) {
            if (error.code === '23505') {
                return res.status(409).json({
                    success: false,
                    message: 'A request already exists.'
                });
            }

            if (error.code === '42501') {
                return res.status(403).json({
                    success: false,
                    message: 'You cannot send a request to this member.'
                });
            }

            throw error;
        }

        // Notification failure must not undo the match request.
        const { error: notificationError } =
            await supabaseAdmin
                .from('notifications')
                .insert({
                    user_id: receiverId,
                    sender_id: senderId,
                    target_id: request.id,
                    title: 'New Match Request',

                    message:
                        'Someone sent you a match request. Open My Matches to respond.',

                    type: 'request',
                    is_read: false
                });

        if (notificationError) {
            console.error(
                'Match request notification error:',
                notificationError.message
            );
        }

        return res.status(201).json({
            success: true,
            message: 'Match request sent successfully.',
            request
        });

    } catch (error) {
        console.error(
            'Match request error:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Unable to send match request.'
        });
    }
});

app.patch('/api/match-request/:id/respond', requireAuth, async (req, res) => {
    try {
        const requestId = String(req.params.id || '').trim();
        const decision = String(req.body?.decision || '').trim().toLowerCase();

        if (!UUID_RE.test(requestId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid match request ID.'
            });
        }

        if (!['accepted', 'rejected'].includes(decision)) {
            return res.status(400).json({
                success: false,
                message: 'Decision must be accepted or rejected.'
            });
        }

        if (req.user?.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrators cannot decide match requests.'
            });
        }

        const { data, error } = await req.supabase.rpc(
            'respond_to_match_request',
            {
                _request_id: requestId,
                _decision: decision
            }
        );

        if (error) {
            console.error('Match request response error:', error.message);

            return res.status(400).json({
                success: false,
                message: 'Unable to process this match request.'
            });
        }

        if (!data?.success) {
            return res.status(400).json({
                success: false,
                message: data?.message || 'Match request could not be processed.'
            });
        }

        return res.status(200).json(data);

    } catch (error) {
        console.error('Match request response failed:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to process this match request.'
        });
    }
});


// ==================== VIP & PAYSTACK API ====================

const PAYSTACK_CALLBACK_URL =
    process.env.PAYSTACK_CALLBACK_URL ||
    `${process.env.FRONTEND_URL}/payment-callback.html`;

const VIP_AMOUNT_USD = 15;
const VIP_CURRENCY = 'USD';
const PAYSTACK_API = 'https://api.paystack.co';

function isValidPaymentReference(reference) {
    return /^gc_vip_[0-9a-f-]+_[0-9a-f-]+$/i.test(reference);
}

async function verifyPaystackTransaction(reference) {
    if (!isValidPaymentReference(reference)) {
        throw new Error('Invalid payment reference.');
    }

    const response = await fetch(
        `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
        {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
                'Content-Type': 'application/json'
            },
            signal: AbortSignal.timeout(15000)
        }
    );

    const result = await response.json();

    if (
        !response.ok ||
        result.status !== true ||
        result.data?.status !== 'success' ||
        result.data?.reference !== reference ||
        Number(result.data?.amount) !== VIP_PRICE_USD_CENTS ||
        result.data?.currency !== VIP_CURRENCY
    ) {
        throw new Error('Paystack transaction verification failed.');
    }

    return result.data;
}

async function activateVerifiedVipPayment(reference, transaction) {
    const { data: payment, error: paymentError } = await supabaseAdmin
        .from('payments')
        .select('id, user_id, subscription_id, amount, currency, status')
        .eq('reference', reference)
        .eq('provider', 'paystack')
        .maybeSingle();

    if (paymentError) throw paymentError;

    if (!payment) {
        throw new Error('Payment reference was not found.');
    }

    if (
        Number(payment.amount) !== VIP_AMOUNT_USD ||
        payment.currency !== VIP_CURRENCY
    ) {
        throw new Error('Unexpected payment amount or currency.');
    }

    if (
        transaction.reference !== reference ||
        Number(transaction.amount) !== VIP_PRICE_USD_CENTS ||
        transaction.currency !== VIP_CURRENCY ||
        transaction.status !== 'success'
    ) {
        throw new Error('Payment transaction does not match the record.');
    }

    // Atomic activation prevents duplicate VIP subscriptions.
    const { data: activation, error: activationError } =
        await supabaseAdmin.rpc('activate_vip_payment', {
            p_reference: reference,
            p_provider_transaction_id: String(transaction.id),
            p_verified_at: transaction.paid_at || new Date().toISOString()
        });

    if (activationError) throw activationError;

    if (!activation?.success) {
        throw new Error('VIP activation was not confirmed.');
    }

    const membership = await syncUserVipMembership(payment.user_id);

    return {
        userId: payment.user_id,
        duplicate: activation.duplicate === true,
        membership
    };
}

// ======================================
// VIP STATUS
// ======================================

app.get('/api/vip/status', requireAuth, async (req, res) => {
    try {
        const status = await syncUserVipMembership(req.user.id);

        return res.status(200).json({
            success: true,
            ...status,
            features: {
                canMessageAnyone: status.isVip,
                canSeeLikes: status.isVip
            }
        });

    } catch (error) {
        console.error('VIP status error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to check VIP status.'
        });
    }
});

// ======================================
// INITIALIZE PAYSTACK PAYMENT
// ======================================

app.post('/api/vip/paystack/initialize', requireAuth, async (req, res) => {
    try {
        if (!PAYSTACK_ENABLED || !PAYSTACK_SECRET_KEY) {
            return res.status(503).json({
                success: false,
                message: 'VIP payments are currently unavailable.'
            });
        }

        if (!req.user.email) {
            return res.status(400).json({
                success: false,
                message: 'Your account does not have a valid email address.'
            });
        }

        const membership = await syncUserVipMembership(req.user.id);

        if (membership.isVip) {
            return res.status(409).json({
                success: false,
                message: 'You already have an active VIP membership.'
            });
        }

        const reference =
            `gc_vip_${req.user.id}_${crypto.randomUUID()}`;

        const { error: insertError } = await supabaseAdmin
            .from('payments')
            .insert({
                user_id: req.user.id,
                provider: 'paystack',
                reference,
                amount: VIP_AMOUNT_USD,
                currency: VIP_CURRENCY,
                status: 'pending'
            });

        if (insertError) throw insertError;

        const response = await fetch(
            `${PAYSTACK_API}/transaction/initialize`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    email: req.user.email,
                    amount: VIP_PRICE_USD_CENTS,
                    currency: VIP_CURRENCY,
                    reference,
                    callback_url: PAYSTACK_CALLBACK_URL,
                    metadata: {
                        user_id: req.user.id,
                        plan: 'vip_60_days'
                    }
                }),
                signal: AbortSignal.timeout(15000)
            }
        );

        const payload = await response.json();

        if (
            !response.ok ||
            payload.status !== true ||
            payload.data?.reference !== reference ||
            !payload.data?.authorization_url
        ) {
            await supabaseAdmin
                .from('payments')
                .update({ status: 'failed' })
                .eq('reference', reference)
                .eq('status', 'pending');

            return res.status(502).json({
                success: false,
                message: 'Paystack initialization failed. Please try again.'
            });
        }

        return res.status(200).json({
            success: true,
            reference,
            authorizationUrl: payload.data.authorization_url,
            accessCode: payload.data.access_code
        });

    } catch (error) {
        console.error('Paystack initialization error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to initialize VIP payment.'
        });
    }
});

// ======================================
// AUTHENTICATED PAYMENT VERIFICATION
// ======================================

app.post('/api/vip/paystack/verify', requireAuth, async (req, res) => {
    try {
        if (!PAYSTACK_ENABLED || !PAYSTACK_SECRET_KEY) {
            return res.status(503).json({
                success: false,
                message: 'Payment verification is unavailable.'
            });
        }

        const reference = String(req.body?.reference || '').trim();

        if (!isValidPaymentReference(reference)) {
            return res.status(400).json({
                success: false,
                message: 'A valid payment reference is required.'
            });
        }

        // Verify ownership before contacting Paystack.
        const { data: payment, error } = await supabaseAdmin
            .from('payments')
            .select('id, user_id, status')
            .eq('reference', reference)
            .eq('provider', 'paystack')
            .eq('user_id', req.user.id)
            .maybeSingle();

        if (error) throw error;

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: 'Payment record not found.'
            });
        }

        if (payment.status === 'successful') {
            const status = await syncUserVipMembership(req.user.id);

            return res.status(200).json({
                success: true,
                activated: true,
                duplicate: true,
                ...status
            });
        }

        if (payment.status !== 'pending') {
            return res.status(409).json({
                success: false,
                message: 'This payment is no longer pending.'
            });
        }

        const transaction = await verifyPaystackTransaction(reference);

        const result = await activateVerifiedVipPayment(
            reference,
            transaction
        );

        if (result.userId !== req.user.id) {
            throw new Error('Payment ownership verification failed.');
        }

        return res.status(200).json({
            success: true,
            activated: true,
            duplicate: result.duplicate,
            ...result.membership
        });

    } catch (error) {
        console.error('VIP payment verification error:', error.message);

        return res.status(400).json({
            success: false,
            message: 'Payment could not be verified. Please try again.'
        });
    }
});

// ======================================
// PAYSTACK WEBHOOK
// ======================================

app.post('/api/webhooks/paystack', async (req, res) => {
    try {
        const signature = req.headers['x-paystack-signature'];

        if (
            !PAYSTACK_SECRET_KEY ||
            typeof signature !== 'string' ||
            !/^[a-f0-9]{128}$/i.test(signature) ||
            !Buffer.isBuffer(req.rawBody)
        ) {
            return res.status(401).json({
                received: false,
                message: 'Invalid webhook signature.'
            });
        }

        const expected = crypto
            .createHmac('sha512', PAYSTACK_SECRET_KEY)
            .update(req.rawBody)
            .digest();

        const supplied = Buffer.from(signature, 'hex');

        if (
            supplied.length !== expected.length ||
            !crypto.timingSafeEqual(supplied, expected)
        ) {
            return res.status(401).json({
                received: false,
                message: 'Signature mismatch.'
            });
        }

        const event = JSON.parse(req.rawBody.toString('utf8'));

        if (
            event.event !== 'charge.success' ||
            event.data?.status !== 'success'
        ) {
            return res.status(200).json({ received: true });
        }

        const reference = String(event.data.reference || '');

        // Ignore payments unrelated to Global Love Connect VIP.
        if (!isValidPaymentReference(reference)) {
            return res.status(200).json({ received: true });
        }

        const transaction = await verifyPaystackTransaction(reference);

        await activateVerifiedVipPayment(reference, transaction);

        return res.status(200).json({
            received: true,
            activated: true
        });

    } catch (error) {
        console.error('Paystack webhook error:', error.message);

        return res.status(500).json({
            received: false,
            message: 'Webhook processing failed.'
        });
    }
});


// ==================== POSTS, STORIES, EVENTS, NOTIFICATIONS, LIKES ====================

function getImageExtension(mimetype) {
    const extensions = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif'
    };

    return extensions[mimetype] || null;
}

async function removePostMedia(path) {
    if (!path) return;

    const { error } = await supabaseAdmin.storage
        .from('post-media')
        .remove([path]);

    if (error) {
        console.error('Post media cleanup error:', error.message);
    }
}

app.post(
    '/api/posts/upload',
    requireAuth,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, error => {
            if (error) {
                return res.status(
                    error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
                ).json({
                    success: false,
                    message: error.message || 'Invalid image upload.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;
        let postSaved = false;

        try {
            const text = String(req.body?.text || '').trim();

            if (!text && !req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'Write something or select an image.'
                });
            }

            if (text.length > 5000) {
                return res.status(400).json({
                    success: false,
                    message: 'Post text cannot exceed 5000 characters.'
                });
            }

            let imageUrl = null;

            if (req.file) {
                const extension = getImageExtension(req.file.mimetype);

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported image format.'
                    });
                }

                const path =
                    `${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin.storage
                    .from('post-media')
                    .upload(path, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                uploadedPath = path;

                const { data } = supabaseAdmin.storage
                    .from('post-media')
                    .getPublicUrl(path);

                imageUrl = data.publicUrl;
            }

            const { data: post, error } = await req.supabase
                .from('posts')
                .insert({
                    user_id: req.user.id,
                    text,
                    image_url: imageUrl
                })
                .select('id, user_id, text, image_url, created_at')
                .single();

            if (error) throw error;

            postSaved = true;

            return res.status(201).json({
                success: true,
                message: 'Your post has been shared.',
                post
            });

        } catch (error) {
            console.error('Create post error:', error.message);

            if (uploadedPath && !postSaved) {
                await removePostMedia(uploadedPath);
            }

            return res.status(500).json({
                success: false,
                message: 'Unable to share your post right now.'
            });
        }
    }
);

app.get('/api/posts', requireAuth, async (req, res) => {
    try {
        const { data: posts, error } = await req.supabase
            .from('posts')
            .select('id, user_id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) throw error;

        if (!posts?.length) {
            return res.status(200).json([]);
        }

        const postIds = posts.map(post => post.id);
        const authorIds = [...new Set(posts.map(post => post.user_id))];

        const [
            { data: likes, error: likesError },
            { data: comments, error: commentsError }
        ] = await Promise.all([
            req.supabase
                .from('post_likes')
                .select('post_id, user_id')
                .in('post_id', postIds),

            req.supabase
                .from('post_comments')
                .select('id, post_id, user_id, text, created_at')
                .in('post_id', postIds)
                .order('created_at', { ascending: true })
        ]);

        if (likesError) throw likesError;
        if (commentsError) throw commentsError;

        const profileIds = [...new Set([
            ...authorIds,
            ...(comments || []).map(comment => comment.user_id)
        ])];

        const { data: profiles, error: profilesError } = await req.supabase
            .from('profiles')
            .select('id, full_name, profile_picture')
            .in('id', profileIds);

        if (profilesError) throw profilesError;

        const profileMap = new Map(
            (profiles || []).map(profile => [profile.id, profile])
        );

        const likesByPost = new Map();
        const commentsByPost = new Map();

        for (const like of likes || []) {
            const list = likesByPost.get(like.post_id) || [];
            list.push({ userId: like.user_id });
            likesByPost.set(like.post_id, list);
        }

        for (const comment of comments || []) {
            const commenter = profileMap.get(comment.user_id) || {};
            const list = commentsByPost.get(comment.post_id) || [];

            list.push({
                _id: comment.id,
                text: comment.text,
                userId: comment.user_id,
                fullName: commenter.full_name || 'Member',
                profilePicture: commenter.profile_picture || null,
                createdAt: comment.created_at
            });

            commentsByPost.set(comment.post_id, list);
        }

        const result = posts.map(post => {
            const author = profileMap.get(post.user_id) || {};

            return {
                _id: post.id,
                userId: post.user_id,
                fullName: author.full_name || 'Community Member',
                profilePicture: author.profile_picture || null,
                text: post.text || '',
                image: post.image_url || null,
                createdAt: post.created_at,
                likes: likesByPost.get(post.id) || [],
                comments: commentsByPost.get(post.id) || []
            };
        });

        return res.status(200).json(result);

    } catch (error) {
        console.error('Load community posts error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load community posts.'
        });
    }
});

// ==================== ADMIN ANNOUNCEMENTS / FEED ====================

app.get('/api/admin/feed', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('admin_announcements')
            .select('id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) throw error;

        return res.status(200).json({
            success: true,
            announcements: (data || []).map(item => ({
                _id: item.id,
                text: item.text || '',
                image: item.image_url || null,
                createdAt: item.created_at
            }))
        });

    } catch (error) {
        console.error('Load admin feed error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load community announcements.'
        });
    }
});


// Publish announcement with optional image
app.post(
    '/api/admin/feed',
    requireAuth,
    requireAdmin,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, error => {
            if (error) {
                return res.status(
                    error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
                ).json({
                    success: false,
                    message: error.message || 'Invalid announcement image.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;
        let announcementSaved = false;

        try {
            const text = String(req.body?.text || '').trim();

            if (!text && !req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'Write an announcement or select an image.'
                });
            }

            if (text.length > 5000) {
                return res.status(400).json({
                    success: false,
                    message: 'Announcement cannot exceed 5000 characters.'
                });
            }

            let imageUrl = null;

            if (req.file) {
                const extension = getImageExtension(req.file.mimetype);

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported announcement image format.'
                    });
                }

                const path =
                    `announcements/${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin.storage
                    .from('post-media')
                    .upload(path, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                uploadedPath = path;

                const { data } = supabaseAdmin.storage
                    .from('post-media')
                    .getPublicUrl(path);

                imageUrl = data.publicUrl;
            }

            const { data: announcement, error } = await supabaseAdmin
                .from('admin_announcements')
                .insert({
                    admin_id: req.user.id,
                    text,
                    image_url: imageUrl
                })
                .select('id, text, image_url, created_at')
                .single();

            if (error) throw error;

            announcementSaved = true;

            return res.status(201).json({
                success: true,
                message: 'Announcement published successfully.',
                announcement: {
                    _id: announcement.id,
                    text: announcement.text || '',
                    image: announcement.image_url || null,
                    createdAt: announcement.created_at
                }
            });

        } catch (error) {
            if (uploadedPath && !announcementSaved) {
                await removePostMedia(uploadedPath);
            }

            console.error('Publish announcement error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to publish announcement.'
            });
        }
    }
);


// Load official announcements for authenticated members
app.get('/api/feed/announcements', requireAuth, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('admin_announcements')
            .select('id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) throw error;

        return res.status(200).json({
            success: true,
            announcements: (data || []).map(item => ({
                _id: item.id,
                text: item.text || '',
                image: item.image_url || null,
                createdAt: item.created_at
            }))
        });

    } catch (error) {
        console.error('Load member announcements error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load community announcements.'
        });
    }
});


// Delete announcement

app.delete(
    '/api/admin/feed/:id',
    requireAuth,
    requireAdmin,
    async (req, res) => {
        try {
            const id = String(req.params.id || '').trim();

            if (!UUID_RE.test(id)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid announcement ID.'
                });
            }

            const { data: announcement, error: lookupError } =
                await supabaseAdmin
                    .from('admin_announcements')
                    .select('id, image_url')
                    .eq('id', id)
                    .maybeSingle();

            if (lookupError) throw lookupError;

            if (!announcement) {
                return res.status(404).json({
                    success: false,
                    message: 'Announcement not found.'
                });
            }

            const { data: deleted, error: deleteError } =
                await supabaseAdmin
                    .from('admin_announcements')
                    .delete()
                    .eq('id', id)
                    .select('id')
                    .maybeSingle();

            if (deleteError) throw deleteError;

            if (!deleted) {
                return res.status(409).json({
                    success: false,
                    message: 'Announcement was already removed.'
                });
            }

            if (announcement.image_url) {
                try {
                    const imageUrl = new URL(announcement.image_url);

                    const { data } = supabaseAdmin.storage
                        .from('post-media')
                        .getPublicUrl('');

                    const bucketUrl = new URL(data.publicUrl);

                    if (
                        imageUrl.origin === bucketUrl.origin &&
                        imageUrl.pathname.startsWith(bucketUrl.pathname)
                    ) {
                        const path = decodeURIComponent(
                            imageUrl.pathname.slice(
                                bucketUrl.pathname.length
                            )
                        ).replace(/^\/+/, '');

                        if (path.startsWith('announcements/')) {
                            await removePostMedia(path);
                        }
                    }

                } catch (storageError) {
                    console.error(
                        'Announcement image cleanup error:',
                        storageError.message
                    );
                }
            }

            return res.status(200).json({
                success: true,
                message: 'Announcement deleted successfully.'
            });

        } catch (error) {
            console.error('Delete announcement error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to delete announcement.'
            });
        }
    }
);

app.put('/api/posts/like/:postId', requireAuth, async (req, res) => {
    try {
        const postId = String(req.params.postId || '').trim();

        if (!UUID_RE.test(postId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid post ID.'
            });
        }

        const { data: post, error: postError } = await req.supabase
            .from('posts')
            .select('id')
            .eq('id', postId)
            .maybeSingle();

        if (postError) throw postError;

        if (!post) {
            return res.status(404).json({
                success: false,
                message: 'Post not found.'
            });
        }

        const { data, error } = await req.supabase.rpc(
            'toggle_post_like',
            { p_post_id: postId }
        );

        if (error) throw error;

        return res.status(200).json({
            success: true,
            liked: data.liked,
            likes: Number(data.likes) || 0
        });

    } catch (error) {
        console.error('Toggle post like error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update post like.'
        });
    }
});

app.put('/api/posts/like/:postId', requireAuth, async (req, res) => {
    try {
        const postId = String(req.params.postId || '').trim();

        if (!UUID_RE.test(postId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid post ID.'
            });
        }

        const { data: post, error: postError } = await req.supabase
            .from('posts')
            .select('id')
            .eq('id', postId)
            .maybeSingle();

        if (postError) throw postError;

        if (!post) {
            return res.status(404).json({
                success: false,
                message: 'Post not found.'
            });
        }

        const { data, error } = await req.supabase.rpc(
            'toggle_post_like',
            { p_post_id: postId }
        );

        if (error) throw error;

        return res.status(200).json({
            success: true,
            liked: data.liked,
            likes: Number(data.likes) || 0
        });

    } catch (error) {
        console.error('Toggle post like error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update post like.'
        });
    }
});

app.post('/api/posts/comment/:postId', requireAuth, async (req, res) => {
    try {
        const postId = String(req.params.postId || '').trim();
        const text = String(req.body?.text || '').trim();

        if (!UUID_RE.test(postId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid post ID.'
            });
        }

        if (!text || text.length > 2000) {
            return res.status(400).json({
                success: false,
                message: 'Comment must contain between 1 and 2000 characters.'
            });
        }

        const { data: post, error: postError } = await req.supabase
            .from('posts')
            .select('id')
            .eq('id', postId)
            .maybeSingle();

        if (postError) throw postError;

        if (!post) {
            return res.status(404).json({
                success: false,
                message: 'Post not found.'
            });
        }

        const { data: comment, error } = await req.supabase
            .from('post_comments')
            .insert({
                post_id: postId,
                user_id: req.user.id,
                text
            })
            .select('id, post_id, user_id, text, created_at')
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            comment
        });

    } catch (error) {
        console.error('Create post comment error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to add comment.'
        });
    }
});

app.post('/api/posts/comment/:postId', requireAuth, async (req, res) => {
    try {
        const postId = String(req.params.postId || '').trim();
        const text = String(req.body.text || '').trim();

        if (!UUID_RE.test(postId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid post ID.'
            });
        }

        if (!text || text.length > 2000) {
            return res.status(400).json({
                success: false,
                message: 'Comment must contain between 1 and 2000 characters.'
            });
        }

        const { data: comment, error } = await req.supabase
            .from('post_comments')
            .insert({
                post_id: postId,
                user_id: req.user.id,
                text
            })
            .select('id, post_id, user_id, text, created_at')
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            comment
        });
    } catch (error) {
        console.error('Create post comment error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to add comment.'
        });
    }
});

app.post(
    '/api/stories/upload',
    requireAuth,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, error => {
            if (error) {
                return res.status(
                    error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
                ).json({
                    success: false,
                    message: error.message || 'Invalid story image.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;
        let storySaved = false;

        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select an image for your story.'
                });
            }

            const caption = String(req.body?.caption || '').trim();

            if (caption.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Story caption cannot exceed 500 characters.'
                });
            }

            const extension = getImageExtension(req.file.mimetype);

            if (!extension) {
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported story image format.'
                });
            }

            const path =
                `${req.user.id}/${crypto.randomUUID()}.${extension}`;

            const { error: uploadError } = await supabaseAdmin.storage
                .from('story-media')
                .upload(path, req.file.buffer, {
                    contentType: req.file.mimetype,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            uploadedPath = path;

            const { data: publicData } = supabaseAdmin.storage
                .from('story-media')
                .getPublicUrl(path);

            const { data: story, error: storyError } = await req.supabase
                .from('stories')
                .insert({
                    user_id: req.user.id,
                    image_url: publicData.publicUrl,
                    caption
                })
                .select('id, user_id, image_url, caption, expires_at, created_at')
                .single();

            if (storyError) throw storyError;

            storySaved = true;

            return res.status(201).json({
                success: true,
                message: 'Story uploaded successfully.',
                story
            });

        } catch (error) {
            if (uploadedPath && !storySaved) {
                const { error: cleanupError } = await supabaseAdmin.storage
                    .from('story-media')
                    .remove([uploadedPath]);

                if (cleanupError) {
                    console.error('Story cleanup error:', cleanupError.message);
                }
            }

            console.error('Story upload error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to upload story.'
            });
        }
    }
);


// ======================================
// ADMIN DELETE COMMUNITY POST
// ======================================

app.delete(
    '/api/admin/post/:id',
    requireAuth,
    requireAdmin,
    async (req, res) => {
        try {
            const postId = String(req.params.id || '').trim();

            if (!UUID_RE.test(postId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid post ID.'
                });
            }

            const { data: post, error: lookupError } = await supabaseAdmin
                .from('posts')
                .select('id, user_id, image_url')
                .eq('id', postId)
                .maybeSingle();

            if (lookupError) throw lookupError;

            if (!post) {
                return res.status(404).json({
                    success: false,
                    message: 'Post not found.'
                });
            }

            const { data: deleted, error: deleteError } =
                await supabaseAdmin
                    .from('posts')
                    .delete()
                    .eq('id', postId)
                    .select('id')
                    .maybeSingle();

            if (deleteError) throw deleteError;

            if (!deleted) {
                return res.status(409).json({
                    success: false,
                    message: 'Post was already removed.'
                });
            }

            if (post.image_url) {
                await removeOwnedMedia(
                    'post-media',
                    post.image_url,
                    `${post.user_id}/`
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Community post deleted successfully.'
            });

        } catch (error) {
            console.error('Admin delete post error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to delete community post.'
            });
        }
    }
);

app.get('/api/stories', requireAuth, async (req, res) => {
    try {
        const { data: stories, error: storiesError } = await req.supabase
            .from('stories')
            .select('id, user_id, image_url, caption, expires_at, created_at')
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false })
            .limit(200);

        if (storiesError) throw storiesError;

        if (!stories?.length) {
            return res.status(200).json([]);
        }

        const userIds = [...new Set(
            stories.map(story => story.user_id)
        )];

        const { data: profiles, error: profilesError } = await req.supabase
            .from('profiles')
            .select('id, full_name, profile_picture')
            .in('id', userIds);

        if (profilesError) throw profilesError;

        const profileMap = new Map(
            (profiles || []).map(profile => [profile.id, profile])
        );

        return res.status(200).json(
            stories.map(story => {
                const author = profileMap.get(story.user_id) || {};

                return {
                    _id: story.id,
                    userId: story.user_id,
                    fullName: author.full_name || 'Community Member',
                    profilePicture: author.profile_picture || null,
                    image: story.image_url,
                    caption: story.caption || '',
                    createdAt: story.created_at,
                    expiresAt: story.expires_at
                };
            })
        );

    } catch (error) {
        console.error('Load stories error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load community stories.'
        });
    }
});

async function removeOwnedMedia(bucket, imageUrl, allowedPrefix = '') {
    if (!imageUrl) return;

    try {
        const image = new URL(imageUrl);

        const { data } = supabaseAdmin.storage
            .from(bucket)
            .getPublicUrl('');

        const base = new URL(data.publicUrl);
        const basePath = base.pathname.replace(/\/+$/, '') + '/';

        if (
            image.origin !== base.origin ||
            !image.pathname.startsWith(basePath)
        ) {
            return;
        }

        const path = decodeURIComponent(
            image.pathname.slice(basePath.length)
        );

        if (
            !path ||
            path.startsWith('/') ||
            path.includes('..') ||
            (allowedPrefix && !path.startsWith(allowedPrefix))
        ) {
            return;
        }

        const { error } = await supabaseAdmin.storage
            .from(bucket)
            .remove([path]);

        if (error) {
            console.error('Media cleanup error:', error.message);
        }

    } catch (error) {
        console.error('Media cleanup error:', error.message);
    }
}

// ======================================
// ADMIN EVENT MANAGEMENT
// ======================================

// Create an event with an optional image
app.post(
    '/api/admin/events',
    requireAuth,
    requireAdmin,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, error => {
            if (error) {
                return res.status(
                    error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
                ).json({
                    success: false,
                    message: error.message || 'Invalid event image.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;
        let eventSaved = false;

        try {
            const title = String(req.body?.title || '').trim();
            const location = String(req.body?.location || '').trim();
            const description = String(req.body?.description || '').trim();
            const dateValue = req.body?.date;

            if (!title || !location || !description || !dateValue) {
                return res.status(400).json({
                    success: false,
                    message: 'Complete all event details.'
                });
            }

            if (
                title.length > 200 ||
                location.length > 300 ||
                description.length > 5000
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'One or more event fields exceed the allowed length.'
                });
            }

            const date = new Date(dateValue);

            if (
                Number.isNaN(date.getTime()) ||
                date.getTime() <= Date.now()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select a valid future event date.'
                });
            }

            let imageUrl = null;

            if (req.file) {
                const extension = getImageExtension(req.file.mimetype);

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported event image format.'
                    });
                }

                const path =
                    `events/${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin.storage
                    .from('post-media')
                    .upload(path, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                uploadedPath = path;

                const { data } = supabaseAdmin.storage
                    .from('post-media')
                    .getPublicUrl(path);

                imageUrl = data.publicUrl;
            }

            const { data: event, error: insertError } = await supabaseAdmin
                .from('events')
                .insert({
                    title,
                    location,
                    event_date: date.toISOString(),
                    description,
                    image_url: imageUrl
                })
                .select('id, title, location, event_date, description, image_url, created_at')
                .single();

            if (insertError) throw insertError;

            eventSaved = true;

            // Notify members without Supabase's default 1000-row limit.
            try {
                let lastId = null;
                const pageSize = 500;

                const eventMessage =
                    `${event.title} — ${event.location}. Event date: ` +
                    new Date(event.event_date).toLocaleString('en-US', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'UTC'
                    });

                while (true) {
                    let query = supabaseAdmin
                        .from('profiles')
                        .select('id')
                        .order('id', { ascending: true })
                        .limit(pageSize);

                    if (lastId) {
                        query = query.gt('id', lastId);
                    }

                    const { data: profiles, error: profilesError } =
                        await query;

                    if (profilesError) throw profilesError;

                    if (!profiles?.length) break;

                    const notifications = profiles
                        .filter(profile => profile.id !== req.user.id)
                        .map(profile => ({
                            user_id: profile.id,
                            sender_id: req.user.id,
                            target_id: event.id,
                            title: 'New Community Event',
                            message: eventMessage.slice(0, 500),
                            type: 'event',
                            is_read: false
                        }));

                    if (notifications.length) {
                        const { error: notificationError } =
                            await supabaseAdmin
                                .from('notifications')
                                .insert(notifications);

                        if (notificationError) throw notificationError;
                    }

                    lastId = profiles[profiles.length - 1].id;

                    if (profiles.length < pageSize) break;
                }

            } catch (notificationError) {
                console.error(
                    'Event notification error:',
                    notificationError.message
                );
            }

            return res.status(201).json({
                success: true,
                message: 'Event created successfully.',
                event
            });

        } catch (error) {
            if (uploadedPath && !eventSaved) {
                await removePostMedia(uploadedPath);
            }

            console.error('Admin create event error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to create event.'
            });
        }
    }
);

// Delete an event
app.delete(
    '/api/admin/events/:id',
    requireAuth,
    requireAdmin,
    async (req, res) => {
        try {
            const eventId = String(req.params.id || '').trim();

            if (!UUID_RE.test(eventId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const { data: event, error: lookupError } =
                await supabaseAdmin
                    .from('events')
                    .select('id, image_url')
                    .eq('id', eventId)
                    .maybeSingle();

            if (lookupError) throw lookupError;

            if (!event) {
                return res.status(404).json({
                    success: false,
                    message: 'Event not found.'
                });
            }

            const { data: deleted, error: deleteError } =
                await supabaseAdmin
                    .from('events')
                    .delete()
                    .eq('id', eventId)
                    .select('id')
                    .maybeSingle();

            if (deleteError) throw deleteError;

            if (!deleted) {
                return res.status(409).json({
                    success: false,
                    message: 'Event was already removed.'
                });
            }

            if (event.image_url) {
                await removeOwnedMedia(
                    'post-media',
                    event.image_url,
                    'events/'
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Event deleted successfully.'
            });

        } catch (error) {
            console.error('Admin delete event error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Unable to delete event.'
            });
        }
    }
);

app.get('/api/events', requireAuth, async (req, res) => {
    try {
        const { data: events, error } = await req.supabase
            .from('events')
            .select('id, title, location, event_date, description, image_url, created_at')
            .gte('event_date', new Date().toISOString())
            .order('event_date', { ascending: true })
            .limit(100);

        if (error) throw error;

        return res.status(200).json(
            (events || []).map(event => ({
                id: event.id,
                title: event.title,
                location: event.location,
                date: event.event_date,
                description: event.description || '',
                image: event.image_url || '',
                attendees: 0
            }))
        );

    } catch (error) {
        console.error('Load events error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load community events.'
        });
    }
});


app.get('/api/notifications/:userId', requireAuth, async (req, res) => {
    try {
        const userId = String(req.params.userId || '').trim();

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user ID.'
            });
        }

        if (userId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: 'You cannot access another member’s notifications.'
            });
        }

        const vipStatus = await syncUserVipMembership(req.user.id);
        const isVip = vipStatus.isVip === true;

        const { data: notifications, error } = await supabaseAdmin
            .from('notifications')
            .select(`
                id,
                sender_id,
                target_id,
                title,
                message,
                type,
                is_read,
                created_at
            `)
            .eq('user_id', req.user.id)
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) throw error;

        const rows = notifications || [];

        const likerIds = isVip
            ? [...new Set(
                rows
                    .filter(notification =>
                        String(notification.type || '').trim().toLowerCase() === 'like'
                    )
                    .map(notification => notification.sender_id)
                    .filter(id => id && UUID_RE.test(id))
            )]
            : [];

        const likerProfiles = new Map();

        if (likerIds.length) {
            const { data: profiles, error: profilesError } =
                await supabaseAdmin
                    .from('profiles')
                    .select('id, full_name, profile_picture')
                    .in('id', likerIds);

            if (profilesError) throw profilesError;

            for (const profile of profiles || []) {
                likerProfiles.set(profile.id, {
                    id: profile.id,
                    fullName: profile.full_name || 'Member',
                    profilePicture: profile.profile_picture || null
                });
            }
        }

        const safeNotifications = rows.map(notification => {
            const type = String(notification.type || 'general')
                .trim()
                .toLowerCase();

            const result = {
                id: notification.id,
                title: notification.title || '',
                message: notification.message || '',
                type,
                is_read: notification.is_read,
                created_at: notification.created_at
            };

            if (type === 'like') {
                if (isVip) {
                    result.sender =
                        likerProfiles.get(notification.sender_id) || null;

                    result.sender_id = notification.sender_id;
                    result.target_id = notification.sender_id;
                } else {
                    result.title = 'Someone liked you';
                    result.message = 'Upgrade to VIP to see who liked you.';
                }

                return result;
            }

            result.target_id = notification.target_id || null;

            return result;
        });

        return res.status(200).json({
            success: true,
            membership: isVip ? 'VIP' : 'Free',
            notifications: safeNotifications
        });

    } catch (error) {
        console.error('Load notifications error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load notifications.'
        });
    }
});

// ==================== NOTIFICATIONS ====================

app.patch('/api/notifications/read-all', requireAuth, async (req, res) => {
    try {
        const { error } = await req.supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('user_id', req.user.id)
            .eq('is_read', false);

        if (error) throw error;
        return res.json({ success: true });
    } catch (error) {
        console.error('Read all notifications:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to mark notifications as read.'
        });
    }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();

        if (!UUID_RE.test(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid notification ID.'
            });
        }

        const { data, error } = await req.supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('id', id)
            .eq('user_id', req.user.id)
            .select('id')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found.'
            });
        }

        return res.json({ success: true });
    } catch (error) {
        console.error('Read notification:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update notification.'
        });
    }
});


// ==================== PROFILE LIKES ====================

app.post('/api/like', requireAuth, async (req, res) => {
    try {
        const senderId = req.user.id;
        const targetId = String(
            req.body?.targetId ||
            req.body?.userId ||
            req.body?.to_user ||
            req.body?.toUser ||
            ''
        ).trim();

        if (!UUID_RE.test(targetId) || targetId === senderId) {
            return res.status(400).json({
                success: false,
                message: 'A valid member ID is required.'
            });
        }

        const { data: target, error: targetError } =
            await supabaseAdmin
                .from('profiles')
                .select('id, account_status')
                .eq('id', targetId)
                .maybeSingle();

        if (targetError) throw targetError;

        // FIX: Accept both Active and active
        if (
            !target ||
            String(target.account_status).toLowerCase() !== 'active'
        ) {
            return res.status(404).json({
                success: false,
                message: 'Member not available.'
            });
        }

        const { data: like, error } = await req.supabase
            .from('likes')
            .insert({
                from_user: senderId,
                to_user: targetId
            })
            .select('id, from_user, to_user, created_at')
            .single();

        if (error?.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'You have already liked this member.'
            });
        }

        if (error?.code === '42501') {
            return res.status(403).json({
                success: false,
                message: 'You cannot like this member.'
            });
        }

        if (error) throw error;

        const { error: notificationError } = await supabaseAdmin
            .from('notifications')
            .insert({
                user_id: targetId,
                sender_id: senderId,
                target_id: like.id,
                title: 'Someone liked you',
                message: 'Someone liked your profile.',
                type: 'like',
                is_read: false
            });

        if (notificationError) {
            console.error(
                'Like notification:',
                notificationError.message
            );
        }

        return res.status(201).json({
            success: true,
            message: 'Like sent successfully.',
            like
        });
    } catch (error) {
        console.error('Send like:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to send like.'
        });
    }
});

// ==================== MEMBER SUPPORT ====================

app.get('/api/support/conversations', requireAuth, async (req, res) => {
    try {
        const { data, error } = await req.supabase
            .from('support_conversations')
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .eq('user_id', req.user.id)
            .order('updated_at', { ascending: false });

        if (error) throw error;

        return res.json({
            success: true,
            conversations: data || []
        });
    } catch (error) {
        console.error('Load support:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support conversations.'
        });
    }
});

app.post('/api/support/conversations', requireAuth, async (req, res) => {
    try {
        const subject = String(
            req.body?.subject || 'Support request'
        ).trim();

        if (!subject || subject.length > 120) {
            return res.status(400).json({
                success: false,
                message: 'Subject must be between 1 and 120 characters.'
            });
        }

        const { data, error } = await req.supabase
            .from('support_conversations')
            .insert({
                user_id: req.user.id,
                subject,
                status: 'open'
            })
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            conversation: data
        });
    } catch (error) {
        console.error('Create support:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to create support conversation.'
        });
    }
});

app.get('/api/support/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const id = req.params.id;

        if (!UUID_RE.test(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid conversation ID.'
            });
        }

        const { data: conversation, error: conversationError } =
            await req.supabase
                .from('support_conversations')
                .select('id')
                .eq('id', id)
                .eq('user_id', req.user.id)
                .maybeSingle();

        if (conversationError) throw conversationError;

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        const { data, error } = await req.supabase
            .from('support_messages')
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .eq('conversation_id', id)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return res.json({
            success: true,
            messages: data || []
        });
    } catch (error) {
        console.error('Load support messages:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support messages.'
        });
    }
});

app.post('/api/support/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const id = req.params.id;
        const message = String(req.body?.message || '').trim();

        if (!UUID_RE.test(id) || !message || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Valid conversation and message are required.'
            });
        }

        const { data: conversation, error: conversationError } =
            await req.supabase
                .from('support_conversations')
                .select('id')
                .eq('id', id)
                .eq('user_id', req.user.id)
                .maybeSingle();

        if (conversationError) throw conversationError;

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        const { data, error } = await req.supabase
            .from('support_messages')
            .insert({
                conversation_id: id,
                sender_id: req.user.id,
                message
            })
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .single();

        if (error) throw error;

        const { error: activityError } = await req.supabase
            .from('support_conversations')
            .update({
                status: 'open',
                updated_at: new Date().toISOString()
            })
            .eq('id', id)
            .eq('user_id', req.user.id);

        if (activityError) {
            console.error('Support activity:', activityError.message);
        }

        return res.status(201).json({
            success: true,
            message: data
        });
    } catch (error) {
        console.error('Send support message:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to send support message.'
        });
    }
});


// ==================== ADMIN STATISTICS ====================

app.get('/api/admin/stats', requireAuth, requireAdmin, async (req, res) => {
    try {
        const onlineSince = new Date(
            Date.now() - 5 * 60 * 1000
        ).toISOString();

        const results = await Promise.all([
            supabaseAdmin.from('profiles')
                .select('id', { count: 'exact', head: true }),

            supabaseAdmin.from('profiles')
                .select('id', { count: 'exact', head: true })
                .gte('last_seen', onlineSince),

            supabaseAdmin.from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('membership', 'VIP'),

            supabaseAdmin.from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('account_status', 'banned'),

            supabaseAdmin.from('support_conversations')
                .select('id', { count: 'exact', head: true })
                .in('status', ['open', 'in_progress']),

            supabaseAdmin.from('reports')
                .select('id', { count: 'exact', head: true })
                .eq('status', 'open')
        ]);

        for (const result of results) {
            if (result.error) throw result.error;
        }

        return res.json({
            success: true,
            totalMembers: results[0].count || 0,
            onlineMembers: results[1].count || 0,
            vipMembers: results[2].count || 0,
            bannedMembers: results[3].count || 0,
            openSupport: results[4].count || 0,
            openReports: results[5].count || 0
        });
    } catch (error) {
        console.error('Admin stats:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load dashboard statistics.'
        });
    }
});


// ==================== ADMIN MEMBER MANAGEMENT ====================

async function getAdminTarget(userId) {
    const { data, error } =
        await supabaseAdmin.auth.admin.getUserById(userId);

    if (error && error.status === 404) return null;
    if (error) throw error;

    return data?.user || null;
}

app.put('/api/admin/verify/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update({ verification_status: 'verified' })
            .eq('id', userId)
            .select('id, verification_status')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        return res.json({
            success: true,
            message: 'Member verified successfully.',
            member: data
        });
    } catch (error) {
        console.error('Verify member:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to verify member.'
        });
    }
});

app.put('/api/admin/ban/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId) || userId === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        const target = await getAdminTarget(userId);

        if (!target) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be banned.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update({ account_status: 'banned' })
            .eq('id', userId)
            .select('id, account_status')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Member profile not found.'
            });
        }

        return res.json({
            success: true,
            message: 'Member banned successfully.',
            member: data
        });
    } catch (error) {
        console.error('Ban member:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to ban member.'
        });
    }
});

app.put('/api/admin/unban/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        const target = await getAdminTarget(userId);

        if (!target) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be changed.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update({ account_status: 'active' })
            .eq('id', userId)
            .select('id, account_status')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Member profile not found.'
            });
        }

        return res.json({
            success: true,
            message: 'Member unbanned successfully.',
            member: data
        });
    } catch (error) {
        console.error('Unban member:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to unban member.'
        });
    }
});

app.delete('/api/admin/user/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId) || userId === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        const target = await getAdminTarget(userId);

        if (!target) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be deleted.'
            });
        }

        const { error } =
            await supabaseAdmin.auth.admin.deleteUser(userId);

        if (error) throw error;

        return res.json({
            success: true,
            message: 'Member deleted successfully.'
        });
    } catch (error) {
        console.error('Delete member:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to delete member.'
        });
    }
});

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('profiles')
            .select(`
                id, full_name, email, country, membership,
                verification_status, account_status,
                profile_picture, created_at
            `)
            .order('created_at', { ascending: false })
            .limit(500);

        if (error) throw error;

        return res.json((data || []).map(user => ({
            _id: user.id,
            id: user.id,
            fullName: user.full_name || '',
            email: user.email || '',
            country: user.country || '',
            membership: user.membership || 'Free',
            verificationStatus: user.verification_status || 'pending',
            status: user.account_status || 'active',
            profilePicture: user.profile_picture || ''
        })));
    } catch (error) {
        console.error('Admin users:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load members.'
        });
    }
});


// ==================== ADMIN VIP GRANT ====================

app.post('/api/admin/vip/grant', requireAuth, requireAdmin, async (req, res) => {
    let createdSubscriptionId = null;
    let auditCompleted = false;
    let targetUserId = null;

    try {
        targetUserId = String(
            req.body?.userId || req.body?.targetUserId || ''
        ).trim();

        const days = Number(
            req.body?.days ?? VIP_DURATION_DAYS
        );

        const reason = String(
            req.body?.reason || 'Manual admin grant'
        ).trim().slice(0, 1000);

        if (!UUID_RE.test(targetUserId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid user ID is required.'
            });
        }

        if (!Number.isInteger(days) || days < 1 || days > 365) {
            return res.status(400).json({
                success: false,
                message: 'VIP duration must be between 1 and 365 days.'
            });
        }

        const { data: member, error: memberError } = await supabaseAdmin
            .from('profiles')
            .select('id')
            .eq('id', targetUserId)
            .maybeSingle();

        if (memberError) throw memberError;

        if (!member) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        const now = new Date();
        const expiresAt = new Date(
            now.getTime() + days * 86400000
        ).toISOString();

        const { data: sub, error: subError } = await supabaseAdmin
            .from('subscriptions')
            .insert({
                user_id: targetUserId,
                plan: 'vip_admin_grant',
                amount: 0,
                currency: 'USD',
                source: 'admin_grant',
                status: 'active',
                starts_at: now.toISOString(),
                expires_at: expiresAt
            })
            .select('id, user_id, plan, amount, currency, source, status, starts_at, expires_at')
            .single();

        if (subError) throw subError;

        createdSubscriptionId = sub.id;

        const { error: auditError } = await supabaseAdmin
            .from('vip_admin_audit')
            .insert({
                target_user_id: targetUserId,
                granted_by: req.user.id,
                subscription_id: sub.id,
                action: 'granted',
                duration_days: days,
                notes: reason
            });

        if (auditError) throw auditError;
        auditCompleted = true;

        const vipStatus = await syncUserVipMembership(targetUserId);

        const { error: notificationError } = await supabaseAdmin
            .from('notifications')
            .insert({
                user_id: targetUserId,
                sender_id: req.user.id,
                target_id: targetUserId,
                type: 'system',
                title: 'VIP Granted by Admin',
                message: `Your VIP membership is active for ${days} days.`,
                is_read: false
            });

        if (notificationError) {
            console.error('VIP notification:', notificationError.message);
        }

        return res.json({
            success: true,
            message: 'VIP membership granted successfully.',
            subscription: sub,
            vipStatus
        });
    } catch (error) {
        console.error('VIP grant:', error.message);

        // Roll back only before the audit has been committed.
        // After auditing, retain the grant for reconciliation.
        if (createdSubscriptionId && !auditCompleted) {
            const { error: rollbackError } = await supabaseAdmin
                .from('subscriptions')
                .delete()
                .eq('id', createdSubscriptionId)
                .eq('source', 'admin_grant');

            if (rollbackError) {
                console.error('VIP rollback:', rollbackError.message);
            }

            if (targetUserId) {
                try {
                    await syncUserVipMembership(targetUserId);
                } catch (syncError) {
                    console.error('VIP rollback sync:', syncError.message);
                }
            }
        }

        return res.status(500).json({
            success: false,
            message: auditCompleted
                ? 'VIP grant was recorded, but membership synchronization failed. Do not retry until checked.'
                : 'Unable to grant VIP.'
        });
    }
});


// ==================== ADMIN VIP REVOKE ====================

app.post('/api/admin/vip/revoke', requireAuth, requireAdmin, async (req, res) => {
    try {
        const targetUserId = String(
            req.body?.userId || req.body?.targetUserId || ''
        ).trim();

        const reason = String(
            req.body?.reason || 'Manual admin revocation'
        ).trim().slice(0, 1000);

        if (!UUID_RE.test(targetUserId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid user ID is required.'
            });
        }

        const { data: member, error: memberError } = await supabaseAdmin
            .from('profiles')
            .select('id')
            .eq('id', targetUserId)
            .maybeSingle();

        if (memberError) throw memberError;

        if (!member) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        const { data: grants, error: lookupError } = await supabaseAdmin
            .from('subscriptions')
            .select('id')
            .eq('user_id', targetUserId)
            .eq('source', 'admin_grant')
            .eq('status', 'active');

        if (lookupError) throw lookupError;

        const grantIds = (grants || []).map(grant => grant.id);
        let revokedIds = [];

        if (grantIds.length) {
            const { data, error } = await supabaseAdmin
                .from('subscriptions')
                .update({ status: 'revoked' })
                .in('id', grantIds)
                .eq('status', 'active')
                .select('id');

            if (error) throw error;
            revokedIds = (data || []).map(row => row.id);
        }

        const auditRows = revokedIds.length
            ? revokedIds.map(id => ({
                target_user_id: targetUserId,
                granted_by: req.user.id,
                subscription_id: id,
                action: 'revoked',
                duration_days: null,
                notes: reason
            }))
            : [{
                target_user_id: targetUserId,
                granted_by: req.user.id,
                subscription_id: null,
                action: 'revoke',
                duration_days: null,
                notes: reason
            }];

        const { error: auditError } = await supabaseAdmin
            .from('vip_admin_audit')
            .insert(auditRows);

        if (auditError) {
            if (revokedIds.length) {
                const { error: rollbackError } = await supabaseAdmin
                    .from('subscriptions')
                    .update({ status: 'active' })
                    .in('id', revokedIds)
                    .eq('status', 'revoked');

                if (rollbackError) {
                    console.error('VIP revoke rollback:', rollbackError.message);
                }
            }

            throw auditError;
        }

        const vipStatus = await syncUserVipMembership(targetUserId);

        return res.json({
            success: true,
            message: 'Manual VIP grants revoked successfully.',
            revokedCount: revokedIds.length,
            vipStatus
        });
    } catch (error) {
        console.error('VIP revoke:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to revoke VIP. Check server logs before retrying.'
        });
    }
});


// ==================== ADMIN SUPPORT ====================

app.get('/api/admin/support/conversations', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data: conversations, error } = await supabaseAdmin
            .from('support_conversations')
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .order('updated_at', { ascending: false })
            .limit(200);

        if (error) throw error;

        const userIds = [...new Set(
            (conversations || []).map(item => item.user_id)
        )];

        let profiles = [];

        if (userIds.length) {
            const result = await supabaseAdmin
                .from('profiles')
                .select('id, full_name, email, profile_picture')
                .in('id', userIds);

            if (result.error) throw result.error;
            profiles = result.data || [];
        }

        const profileMap = new Map(
            profiles.map(profile => [profile.id, profile])
        );

        return res.json({
            success: true,
            conversations: (conversations || []).map(item => ({
                ...item,
                member: profileMap.get(item.user_id) || null
            }))
        });
    } catch (error) {
        console.error('Admin support:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support conversations.'
        });
    }
});

app.get('/api/admin/support/conversations/:id/messages', requireAuth, requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;

        if (!UUID_RE.test(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid conversation ID.'
            });
        }

        const { data: conversation, error: conversationError } =
            await supabaseAdmin
                .from('support_conversations')
                .select('id')
                .eq('id', id)
                .maybeSingle();

        if (conversationError) throw conversationError;

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('support_messages')
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .eq('conversation_id', id)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return res.json({
            success: true,
            messages: data || []
        });
    } catch (error) {
        console.error('Admin support messages:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support messages.'
        });
    }
});

app.post('/api/admin/support/conversations/:id/messages', requireAuth, requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const message = String(req.body?.message || '').trim();

        if (!UUID_RE.test(id) || !message || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Valid conversation and message are required.'
            });
        }

        const { data: conversation, error: conversationError } =
            await supabaseAdmin
                .from('support_conversations')
                .select('id')
                .eq('id', id)
                .maybeSingle();

        if (conversationError) throw conversationError;

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('support_messages')
            .insert({
                conversation_id: id,
                sender_id: req.user.id,
                message
            })
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .single();

        if (error) throw error;

        const { error: updateError } = await supabaseAdmin
            .from('support_conversations')
            .update({
                assigned_admin: req.user.id,
                status: 'in_progress',
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (updateError) {
            console.error('Support activity:', updateError.message);
        }

        return res.status(201).json({
            success: true,
            message: data
        });
    } catch (error) {
        console.error('Admin support reply:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to send support reply.'
        });
    }
});

app.patch('/api/admin/support/conversations/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const status = req.body?.status;

        if (
            !UUID_RE.test(id) ||
            !['open', 'in_progress', 'resolved'].includes(status)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid conversation ID or support status.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('support_conversations')
            .update({
                status,
                assigned_admin: req.user.id,
                updated_at: new Date().toISOString()
            })
            .eq('id', id)
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        return res.json({
            success: true,
            conversation: data
        });
    } catch (error) {
        console.error('Update support:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to update support conversation.'
        });
    }
});


// ==================== ADMIN REPORTS ====================

app.get('/api/admin/reports', requireAuth, requireAdmin, async (req, res) => {
    try {
        const status = String(req.query.status || 'open').toLowerCase();

        if (!['open', 'resolved', 'dismissed', 'all'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid report status.'
            });
        }

        let query = supabaseAdmin
            .from('reports')
            .select(`
                id, reporter_id, reported_user_id, post_id,
                reason, details, status, reviewed_by,
                created_at, reviewed_at
            `)
            .order('created_at', { ascending: false })
            .limit(500);

        if (status !== 'all') {
            query = query.eq('status', status);
        }

        const { data: reports, error } = await query;

        if (error) throw error;

        const profileIds = [...new Set(
            (reports || [])
                .flatMap(report => [
                    report.reporter_id,
                    report.reported_user_id
                ])
                .filter(Boolean)
        )];

        let profiles = [];

        if (profileIds.length) {
            const result = await supabaseAdmin
                .from('profiles')
                .select('id, full_name')
                .in('id', profileIds);

            if (result.error) throw result.error;
            profiles = result.data || [];
        }

        const profileMap = new Map(
            profiles.map(profile => [profile.id, profile.full_name])
        );

        return res.json({
            success: true,
            reports: (reports || []).map(report => ({
                ...report,
                subject: report.reason,
                description: report.details || '',
                reporter_name:
                    profileMap.get(report.reporter_id) || 'Member',
                reported_member:
                    report.reported_user_id || '',
                reported_member_name: report.reported_user_id
                    ? profileMap.get(report.reported_user_id) || 'Member'
                    : 'Not specified'
            }))
        });
    } catch (error) {
        console.error('Admin reports:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load reports.'
        });
    }
});

app.patch('/api/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const status = req.body?.status;

        if (
            !UUID_RE.test(id) ||
            !['resolved', 'dismissed'].includes(status)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid report ID or status.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('reports')
            .update({
                status,
                reviewed_by: req.user.id,
                reviewed_at: new Date().toISOString()
            })
            .eq('id', id)
            .select('id, status, reviewed_by, reviewed_at')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Report not found.'
            });
        }

        return res.json({
            success: true,
            message: 'Report updated successfully.',
            report: data
        });
    } catch (error) {
        console.error('Update report:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to update report.'
        });
    }
});


// ==================== CONTACT SETTINGS ====================

app.get('/api/admin/contact-details', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('site_settings')
            .select('id, support_email, support_phone, updated_at')
            .eq('id', true)
            .maybeSingle();

        if (error) throw error;

        return res.json({
            success: true,
            contact: data || {
                support_email: '',
                support_phone: ''
            }
        });
    } catch (error) {
        console.error('Contact settings:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load contact details.'
        });
    }
});

app.put('/api/admin/contact-details', requireAuth, requireAdmin, async (req, res) => {
    try {
        const email = String(
            req.body?.support_email || ''
        ).trim();

        const phone = String(
            req.body?.support_phone || ''
        ).trim();

        if (
            email &&
            (email.length > 254 ||
             !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid support email address.'
            });
        }

        if (phone && !/^\+?[0-9()\-\s]{7,20}$/.test(phone)) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid support phone number.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('site_settings')
            .upsert({
                id: true,
                support_email: email || null,
                support_phone: phone || null,
                updated_at: new Date().toISOString()
            }, {
                onConflict: 'id'
            })
            .select('id, support_email, support_phone, updated_at')
            .single();

        if (error) throw error;

        return res.json({
            success: true,
            message: 'Support contact details saved.',
            contact: data
        });
    } catch (error) {
        console.error('Save contact settings:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to save contact details.'
        });
    }
});


// ==================== DIRECT MESSAGING HELPERS ====================

function formatChatMessage(item) {
    return {
        ...item,
        _id: item.id,
        senderId: item.sender_id,
        createdAt: item.created_at,
        seen: item.is_seen,
        image: item.attachment_type === 'image'
            ? item.attachment_url : '',
        voice: item.attachment_type === 'voice'
            ? item.attachment_url : ''
    };
}

async function getDirectConversationMembers(conversationId) {
    const { data, error } = await supabaseAdmin
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId);

    if (error) throw error;
    return data || [];
}

function isDirectParticipant(members, userId) {
    return members.length === 2 &&
        members.some(member => member.user_id === userId);
}

function isValidChatAttachment(url) {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
}


// ==================== CONVERSATION LIST ====================

app.get('/api/messages-list/:userId', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;

        if (
            !UUID_RE.test(req.params.userId) ||
            req.params.userId !== userId
        ) {
            return res.status(403).json({
                success: false,
                message: 'You can only view your own conversations.'
            });
        }

        const { data: memberships, error: memberError } =
            await supabaseAdmin
                .from('conversation_members')
                .select('conversation_id')
                .eq('user_id', userId);

        if (memberError) throw memberError;

        const conversationIds = (memberships || [])
            .map(item => item.conversation_id);

        if (!conversationIds.length) {
            return res.json([]);
        }

        const { data: conversations, error: conversationError } =
            await supabaseAdmin
                .from('conversations')
                .select('id, created_at, updated_at')
                .in('id', conversationIds)
                .order('updated_at', { ascending: false });

        if (conversationError) throw conversationError;

        const { data: participants, error: participantError } =
            await supabaseAdmin
                .from('conversation_members')
                .select('conversation_id, user_id')
                .in('conversation_id', conversationIds);

        if (participantError) throw participantError;

        const otherIds = [...new Set(
            (participants || [])
                .filter(item => item.user_id !== userId)
                .map(item => item.user_id)
        )];

        let profiles = [];

        if (otherIds.length) {
            const result = await supabaseAdmin
                .from('profiles')
                .select('id, full_name, profile_picture, last_seen')
                .in('id', otherIds);

            if (result.error) throw result.error;
            profiles = result.data || [];
        }

        const profileMap = new Map(
            profiles.map(profile => [profile.id, profile])
        );

        const result = await Promise.all(
            (conversations || []).map(async conversation => {
                const members = (participants || []).filter(
                    item => item.conversation_id === conversation.id
                );

                if (!isDirectParticipant(members, userId)) {
                    return null;
                }

                const other = members.find(
                    item => item.user_id !== userId
                );

                const profile = profileMap.get(other.user_id);

                const [latestResult, unreadResult] = await Promise.all([
                    supabaseAdmin
                        .from('messages')
                        .select('id, sender_id, message, attachment_type, is_seen, created_at')
                        .eq('conversation_id', conversation.id)
                        .order('created_at', { ascending: false })
                        .limit(1)
                        .maybeSingle(),

                    supabaseAdmin
                        .from('messages')
                        .select('id', { count: 'exact', head: true })
                        .eq('conversation_id', conversation.id)
                        .neq('sender_id', userId)
                        .eq('is_seen', false)
                ]);

                if (latestResult.error) throw latestResult.error;
                if (unreadResult.error) throw unreadResult.error;

                const latest = latestResult.data;

                return {
                    _id: conversation.id,
                    otherUserId: other.user_id,
                    fullName: profile?.full_name || 'Global Connect Member',
                    profilePicture: profile?.profile_picture || '',
                    lastMessage: latest?.message ||
                        (latest?.attachment_type === 'image' ? 'Photo' :
                         latest?.attachment_type === 'voice' ? 'Voice message' :
                         'Start chatting...'),
                    time: latest?.created_at || conversation.updated_at,
                    unread: unreadResult.count || 0,
                    seen: Boolean(
                        latest?.sender_id === userId && latest?.is_seen
                    ),
                    online: false
                };
            })
        );

        return res.json(result.filter(Boolean));
    } catch (error) {
        console.error('Load conversations:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load conversations.'
        });
    }
});


// ==================== CREATE CONVERSATION ====================
app.post('/api/conversations', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const otherUserId = String(
            req.body?.other_user_id || ''
        ).trim();

        if (
            !UUID_RE.test(otherUserId) ||
            otherUserId === userId
        ) {
            return res.status(400).json({
                success: false,
                message: 'A valid recipient is required.'
            });
        }

        const { data: recipient, error: recipientError } =
            await supabaseAdmin
                .from('profiles')
                .select('id, account_status')
                .eq('id', otherUserId)
                .maybeSingle();

        if (recipientError) throw recipientError;

        // FIX: Accept both Active and active
        if (
            !recipient ||
            String(recipient.account_status).toLowerCase() !== 'active'
        ) {
            return res.status(404).json({
                success: false,
                message: 'Member not available.'
            });
        }

        const gate = await canMessageMember(userId, otherUserId);

        if (!gate.allowed) {
            return res.status(gate.status || 403).json({
                success: false,
                message: gate.message
            });
        }

        const { data: myMemberships, error: myError } =
            await supabaseAdmin
                .from('conversation_members')
                .select('conversation_id')
                .eq('user_id', userId);

        if (myError) throw myError;

        const myIds = (myMemberships || [])
            .map(item => item.conversation_id);

        if (myIds.length) {
            const { data: existing, error: existingError } =
                await supabaseAdmin
                    .from('conversation_members')
                    .select('conversation_id')
                    .in('conversation_id', myIds)
                    .eq('user_id', otherUserId);

            if (existingError) throw existingError;

            for (const item of existing || []) {
                const members = await getDirectConversationMembers(
                    item.conversation_id
                );

                if (isDirectParticipant(members, userId)) {
                    return res.json({
                        success: true,
                        conversation: {
                            id: item.conversation_id
                        },
                        existing: true
                    });
                }
            }
        }

        const { data: conversation, error: createError } =
            await supabaseAdmin
                .from('conversations')
                .insert({})
                .select('id')
                .single();

        if (createError) throw createError;

        const { error: membershipError } = await supabaseAdmin
            .from('conversation_members')
            .insert([
                {
                    conversation_id: conversation.id,
                    user_id: userId
                },
                {
                    conversation_id: conversation.id,
                    user_id: otherUserId
                }
            ]);

        if (membershipError) {
            const { error: cleanupError } = await supabaseAdmin
                .from('conversations')
                .delete()
                .eq('id', conversation.id);

            if (cleanupError) {
                console.error(
                    'Conversation cleanup:',
                    cleanupError.message
                );
            }

            throw membershipError;
        }

        return res.status(201).json({
            success: true,
            conversation,
            existing: false
        });

    } catch (error) {
        console.error('Create conversation:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to start conversation.'
        });
    }
});

// ==================== GET CHAT MESSAGES ====================

app.get('/api/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const conversationId = req.params.id;

        if (!UUID_RE.test(conversationId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid conversation ID.'
            });
        }

        const members = await getDirectConversationMembers(
            conversationId
        );

        if (!isDirectParticipant(members, userId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not a participant in this conversation.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('messages')
            .select(`
                id, conversation_id, sender_id, message,
                attachment_url, attachment_type, voice_duration,
                is_seen, created_at
            `)
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(1000);

        if (error) throw error;

        const unreadIds = (data || [])
            .filter(item =>
                item.sender_id !== userId && !item.is_seen
            )
            .map(item => item.id);

        if (unreadIds.length) {
            const { error: seenError } = await supabaseAdmin
                .from('messages')
                .update({ is_seen: true })
                .eq('conversation_id', conversationId)
                .in('id', unreadIds)
                .eq('is_seen', false);

            if (seenError) {
                console.error('Mark messages seen:', seenError.message);
            }
        }

        return res.json({
            success: true,
            messages: (data || [])
                .slice()
                .reverse()
                .map(formatChatMessage)
        });
    } catch (error) {
        console.error('Load messages:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load messages.'
        });
    }
});


// ==================== SEND CHAT MESSAGE ====================

app.post('/api/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const conversationId = req.params.id;
        const message = String(req.body?.message || '').trim();
        const attachmentUrl = String(
            req.body?.attachment_url || ''
        ).trim();

        const attachmentType = String(
            req.body?.attachment_type || 'text'
        ).trim();

        if (!UUID_RE.test(conversationId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid conversation ID.'
            });
        }

        if (message.length > 5000 || attachmentUrl.length > 2000) {
            return res.status(400).json({
                success: false,
                message: 'Message or attachment is too large.'
            });
        }

        if (!['text', 'image', 'voice'].includes(attachmentType)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid attachment type.'
            });
        }

        if (
            (!message && !attachmentUrl) ||
            (attachmentType === 'text' && (!message || attachmentUrl)) ||
            (attachmentType !== 'text' &&
             (!attachmentUrl || !isValidChatAttachment(attachmentUrl)))
        ) {
            return res.status(400).json({
                success: false,
                message: 'A valid message or attachment is required.'
            });
        }

        const members = await getDirectConversationMembers(
            conversationId
        );

        if (!isDirectParticipant(members, userId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not a participant in this conversation.'
            });
        }

        const recipient = members.find(
            member => member.user_id !== userId
        );

        const gate = await canMessageMember(
            userId,
            recipient.user_id
        );

        if (!gate.allowed) {
            return res.status(gate.status || 403).json({
                success: false,
                message: gate.message
            });
        }

        const { data, error } = await supabaseAdmin
            .from('messages')
            .insert({
                conversation_id: conversationId,
                sender_id: userId,
                message,
                attachment_url: attachmentUrl,
                attachment_type: attachmentType
            })
            .select(`
                id, conversation_id, sender_id, message,
                attachment_url, attachment_type, voice_duration,
                is_seen, created_at
            `)
            .single();

        if (error) throw error;

        const { error: activityError } = await supabaseAdmin
            .from('conversations')
            .update({
                updated_at: new Date().toISOString()
            })
            .eq('id', conversationId);

        if (activityError) {
            console.error('Conversation activity:', activityError.message);
        }

        const notificationMessage =
            attachmentType === 'image'
                ? 'You received a photo.'
                : attachmentType === 'voice'
                    ? 'You received a voice message.'
                    : message;

        const { error: notificationError } = await supabaseAdmin
            .from('notifications')
            .insert({
                user_id: recipient.user_id,
                sender_id: userId,
                target_id: conversationId,
                title: 'New Message',
                message: notificationMessage,
                type: 'message',
                is_read: false
            });

        if (notificationError) {
            console.error('Message notification:', notificationError.message);
        }

        return res.status(201).json({
            success: true,
            message: formatChatMessage(data)
        });
    } catch (error) {
        console.error('Send chat message:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to send message.'
        });
    }
});


// ==================== VERCEL SERVER ====================

// Vercel manages the HTTP listener.
// Do not call app.listen() or process.exit() here.
module.exports = app;