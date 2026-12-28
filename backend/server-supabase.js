require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();

const uploadPostImage = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        const allowedTypes = [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif'
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return callback(new Error('Only JPEG, PNG, WebP and GIF images are allowed.'));
        }

        callback(null, true);
    }
});

const PORT = Number(process.env.SUPABASE_TEST_PORT || 3001);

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
const VIP_PRICE_USD_CENTS = 1500; // $15.00 USD

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Missing Supabase environment variables.');
    process.exit(1);
}

// Trusted backend client. Never expose this key to the browser.
const supabaseAdmin = createClient(
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    }
);

// Public client for Supabase Auth operations.
const supabasePublic = createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    }
);


// Allowed frontend origins.
const allowedOrigins = (
    process.env.FRONTEND_URL ||
    'http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000'
).split(',').map(origin => origin.trim());

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error('Origin not allowed by CORS.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));


app.use(express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
        req.rawBody = Buffer.from(buf);
    }
}));

// Create a Supabase client for the authenticated member (RLS active).
function createUserClient(accessToken) {
    return createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            },
            global: {
                headers: {
                    Authorization: `Bearer ${accessToken}`
                }
            }
        }
    );
}

// Verify Supabase Auth access tokens.
async function requireAuth(req, res, next) {
    try {
        const authorization = req.headers.authorization || '';
        const [scheme, token] = authorization.split(' ');

        if (scheme !== 'Bearer' || !token) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required.'
            });
        }

        const { data, error } = await supabaseAdmin.auth.getUser(token);

        if (error || !data.user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid or expired session.'
            });
        }

        req.user = data.user;
        req.accessToken = token;
        req.supabase = createUserClient(token);

        next();
    } catch (error) {
        console.error('Authentication error:', error.message);

        return res.status(401).json({
            success: false,
            message: 'Authentication failed.'
        });
    }
}

// Administrator access is based on trusted app_metadata.
function requireAdmin(req, res, next) {
    if (req.user?.app_metadata?.role !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Administrator access required.'
        });
    }

    next();
}

// ==================== SHARED VIP / MATCH / BLOCK HELPERS ====================

async function isBlockedBetween(userA, userB) {
    const { data, error } = await supabaseAdmin
        .from('blocks')
        .select('id')
        .or(
            `and(blocker_id.eq.${userA},blocked_id.eq.${userB}),and(blocker_id.eq.${userB},blocked_id.eq.${userA})`
        )
        .limit(1);

    if (error) throw error;
    return Boolean(data && data.length);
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
    return Boolean(data && data.length);
}

async function hasAcceptedMatch(userA, userB) {
    const { data, error } = await supabaseAdmin
        .from('matches')
        .select('id')
        .or(
            `and(user_one.eq.${userA},user_two.eq.${userB}),and(user_one.eq.${userB},user_two.eq.${userA})`
        )
        .limit(1);

    if (error) throw error;
    return Boolean(data && data.length);
}

// Enforce VIP-or-accepted-match rule on the backend.
async function canMessageMember(senderId, recipientId) {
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

// Recompute VIP status across active Paystack + manual admin grants and sync profiles.membership.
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

    const subs = activeSubs || [];
    const isVip = subs.length > 0;
    const latestExpiry = isVip ? subs[0].expires_at : null;
    const sources = [...new Set(subs.map(s => s.source))];

    await supabaseAdmin
        .from('profiles')
        .update({
            membership: isVip ? 'VIP' : 'Free',
            updated_at: nowIso
        })
        .eq('id', userId);

    return {
        isVip,
        membership: isVip ? 'VIP' : 'Free',
        expiresAt: latestExpiry,
        sources
    };
}

// ==================== AUTH ROUTES ====================


app.post('/api/auth/register', async (req, res) => {
    try {
        const fullName = String(req.body.full_name || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');

        const ageValue = String(req.body.age ?? '').trim();
        const age = ageValue ? Number(ageValue) : null;

        const gender = String(req.body.gender || '').trim();
        const lookingFor = String(req.body.looking_for || '').trim();
        const country = String(req.body.country || '').trim();
        const whatsapp = String(req.body.whatsapp || '').trim();
        const occupation = String(req.body.occupation || '').trim();
        const bio = String(req.body.bio || '').trim();

        if (!fullName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Full name, email and password are required.'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain at least 8 characters.'
            });
        }

        if (age !== null && (!Number.isInteger(age) || age < 18 || age > 120)) {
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

        if (lookingFor && !allowedLookingFor.includes(lookingFor)) {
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

        const { data, error } = await supabasePublic.auth.signUp({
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


app.post('/api/auth/verify-signup-code', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const token = String(req.body.code || '').trim();

        if (!email || !/^\d{8}$/.test(token)) {
            return res.status(400).json({
                success: false,
                message: 'Enter your email and valid 8-digit code.'
            });
        }

        const { data, error } = await supabasePublic.auth.verifyOtp({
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

app.post('/api/auth/login', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email and password are required.'
            });
        }

        const { data, error } = await supabasePublic.auth.signInWithPassword({
            email,
            password
        });

        if (error || !data.session) {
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

app.post('/api/auth/forgot-password', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        const frontendOrigin = (
            process.env.FRONTEND_URL ||
            'http://localhost:5500'
        ).split(',')[0].trim();

        const redirectTo =
            process.env.RESET_PASSWORD_REDIRECT_URL ||
            `${frontendOrigin}/reset-password.html`;

        const { error } = await supabasePublic.auth.resetPasswordForEmail(
            email,
            { redirectTo }
        );

        if (error) {
            console.error('Password reset error:', error.message);
        }

        return res.json({
            success: true,
            message: 'If an account exists, a password-reset link will be sent.'
        });
    } catch (error) {
        console.error('Forgot-password error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Password-reset request could not be processed.'
        });
    }
});

// ======================
// ADMIN ACCOUNT PROVISIONING
// ======================

async function provisionAdminAccount() {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
        throw new Error(
            'ADMIN_EMAIL or ADMIN_PASSWORD is missing from backend/.env'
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

    // Find the administrator account, checking all pages.
    while (true) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({
            page,
            perPage
        });

        if (error) throw error;

        adminUser = data.users.find(
            user => user.email?.toLowerCase() === ADMIN_EMAIL
        );

        if (adminUser || data.users.length < perPage) break;

        page++;
    }

    if (!adminUser) {
        // Create administrator account.
        const { data, error } = await supabaseAdmin.auth.admin.createUser({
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

    } else {
        // Synchronize existing administrator password and role.
        const { data, error } =
            await supabaseAdmin.auth.admin.updateUserById(
                adminUser.id,
                {
                    password: ADMIN_PASSWORD,
                    app_metadata: {
                        ...(adminUser.app_metadata || {}),
                        role: 'admin'
                    }
                }
            );

        if (error) throw error;

        adminUser = data.user;

        console.log(
            'Existing administrator account updated successfully.'
        );
    }

    console.log(
        'Administrator provisioning completed:',
        ADMIN_EMAIL
    );
}

// Update password using the authenticated user's session.
app.post('/api/auth/update-password', requireAuth, async (req, res) => {
    try {
        const password = String(req.body.password || '');

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain at least 8 characters.'
            });
        }

        const { error } = await req.supabase.auth.updateUser({ password });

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

// Basic server health check.
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Global Love Connect Supabase server is running.',
        databaseConfigured: true,
        authenticationConfigured: true,
        paystackEnabled: PAYSTACK_ENABLED
    });
});

// ==================== PROFILE & DISCOVER ROUTES ====================

app.get('/api/auth/me', requireAuth, async (req, res) => {
    try {
        const { data: profile, error } = await req.supabase
            .from('profiles')
            .select('id, full_name, email, age, gender, country, whatsapp, occupation, bio, interests, looking_for, profile_picture, membership, verification_status, account_status, passport_number, passport_verified, passport_issued_at, achievements, last_seen, created_at, updated_at')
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

            // Administrator role comes from trusted Supabase Auth metadata.
            isAdmin: req.user.app_metadata?.role === 'admin',

            user: {
                id: req.user.id,
                email: req.user.email,
                ...profile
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

// Issue a passport only to members whose profiles are admin-verified.
app.post('/api/passport/issue', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select(
                'id, full_name, country, profile_picture, membership, verification_status, passport_number, passport_verified, passport_issued_at'
            )
            .eq('id', userId)
            .maybeSingle();

        if (profileError) {
            console.error('Passport profile lookup error:', profileError.message);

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

        const isAdminVerified =
            String(profile.verification_status || '').trim().toLowerCase() === 'verified';

        if (!isAdminVerified) {
            return res.status(403).json({
                success: false,
                message: 'Your profile must be verified by an administrator before a passport can be issued.'
            });
        }

        let passportNumber = profile.passport_number;
        let passportIssuedAt = profile.passport_issued_at;
        let passportVerified = profile.passport_verified === true;

        // Preserve an existing passport; only generate a new one if missing.
        if (!passportNumber || !passportIssuedAt) {
            const candidateNumber = `GC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
            const candidateIssuedAt = passportIssuedAt || new Date().toISOString();

            const { data: updatedProfile, error: updateError } = await supabaseAdmin
                .from('profiles')
                .update({
                    passport_number: candidateNumber,
                    passport_verified: true,
                    passport_issued_at: candidateIssuedAt
                })
                .eq('id', userId)
                .is('passport_number', null)
                .select('passport_number, passport_verified, passport_issued_at')
                .maybeSingle();

            if (updateError) {
                console.error('Passport issuance error:', updateError.message);

                return res.status(500).json({
                    success: false,
                    message: 'Could not issue your passport. Please try again.'
                });
            }

            if (updatedProfile) {
                passportNumber = updatedProfile.passport_number;
                passportVerified = updatedProfile.passport_verified === true;
                passportIssuedAt = updatedProfile.passport_issued_at;
            } else {
                // Another request won the race; re-read the persisted passport.
                const { data: existingProfile, error: rereadError } = await supabaseAdmin
                    .from('profiles')
                    .select('passport_number, passport_verified, passport_issued_at')
                    .eq('id', userId)
                    .maybeSingle();

                if (rereadError || !existingProfile?.passport_number) {
                    return res.status(500).json({
                        success: false,
                        message: 'Could not finalize your passport. Please try again.'
                    });
                }

                passportNumber = existingProfile.passport_number;
                passportVerified = existingProfile.passport_verified === true;
                passportIssuedAt = existingProfile.passport_issued_at;
            }
        }

        // Restore passport_verified only while the member's profile remains admin-verified.
        if (!passportVerified) {
            const { data: verifiedProfile, error: verifyError } = await supabaseAdmin
                .from('profiles')
                .update({ passport_verified: true })
                .eq('id', userId)
                .select('passport_verified')
                .maybeSingle();

            if (verifyError || !verifiedProfile) {
                console.error('Passport verification update error:', verifyError?.message);

                return res.status(500).json({
                    success: false,
                    message: 'Could not verify your passport.'
                });
            }

            passportVerified = verifiedProfile.passport_verified === true;
        }

        const frontendBase = (
            process.env.FRONTEND_URL ||
            'http://localhost:5500'
        )
            .split(',')[0]
            .trim()
            .replace(/\/+$/, '');

        const verificationUrl =
            `${frontendBase}/passport-verify.html?passport=${encodeURIComponent(passportNumber)}`;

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

// Public live passport verification.
app.get('/api/passport/:passportNumber', async (req, res) => {
    try {
        const passportNumber = String(req.params.passportNumber || '')
            .trim()
            .toUpperCase();

        if (!/^GC-[A-F0-9]{12}$/.test(passportNumber)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid passport number.'
            });
        }

        const { data: profile, error } = await supabaseAdmin
            .from('profiles')
            .select(`
                full_name,
                country,
                profile_picture,
                membership,
                passport_number,
                passport_verified,
                passport_issued_at
            `)
            .eq('passport_number', passportNumber)
            .maybeSingle();

        if (error) {
            console.error('Public passport lookup error:', error.message);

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

        const isVerified = profile.passport_verified === true;

        return res.json({
            success: true,
            fullName: profile.full_name || 'Global Connect Member',
            country: profile.country || 'Not provided',
            profilePicture: profile.profile_picture || '',
            membership: profile.membership || 'Free',
            passportNumber: profile.passport_number,
            passportIssuedAt: profile.passport_issued_at,
            passportVerified: isVerified,
            verificationStatus: isVerified ? 'Verified' : 'Not verified'
        });
    } catch (error) {
        console.error('Public passport verification error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Server error during passport verification.'
        });
    }
});

app.get('/api/profile/:id', requireAuth, async (req, res) => {
    try {
        const profileId = String(req.params.id || '').trim();

        if (!UUID_RE.test(profileId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid profile ID.'
            });
        }

        const { data: profile, error } = await req.supabase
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
            console.error('Public profile lookup error:', error.message);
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
            fullName: profile.full_name || 'Member',
            age: profile.age,
            gender: profile.gender,
            country: profile.country,
            occupation: profile.occupation,
            bio: profile.bio,
            interests: profile.interests,
            lookingFor: profile.looking_for,
            profilePicture: profile.profile_picture,
            membership: profile.membership,
            verificationStatus: profile.verification_status,
            lastSeen: profile.last_seen,
            createdAt: profile.created_at
        });
    } catch (error) {
        console.error('Public profile error:', error.message);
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

                    if (!Number.isInteger(age) || age < 18 || age > 120) {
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

        if (updates.full_name !== undefined && !updates.full_name) {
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
                id, full_name, age, gender, country, whatsapp,
                occupation, bio, interests, looking_for,
                profile_picture, updated_at
            `)
            .single();

        if (error) throw error;

        return res.json({
            success: true,
            message: 'Profile updated successfully.',
            user: profile
        });
    } catch (error) {
        console.error('Profile update error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update your profile.'
        });
    }
});


// ==================== PROFILE PHOTO GALLERY ====================

// Upload an additional profile photo
app.post(
    '/api/profile/photos',
    requireAuth,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, (error) => {
            if (error) {
                const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;

                return res.status(status).json({
                    success: false,
                    message: error.message || 'Invalid image upload.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;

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

            const extension = extensions[req.file.mimetype];

            if (!extension) {
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported image format.'
                });
            }

            const userId = req.user.id;

            uploadedPath = `${userId}/${crypto.randomUUID()}.${extension}`;

            const { error: uploadError } = await supabaseAdmin
                .storage
                .from('profile-photos')
                .upload(uploadedPath, req.file.buffer, {
                    contentType: req.file.mimetype,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: publicData } = supabaseAdmin
                .storage
                .from('profile-photos')
                .getPublicUrl(uploadedPath);

            const imageUrl = publicData.publicUrl;

            const { data: photo, error: insertError } = await supabaseAdmin
                .from('profile_photos')
                .insert({
                    user_id: userId,
                    storage_path: uploadedPath,
                    image_url: imageUrl
                })
                .select('id, user_id, image_url, created_at')
                .single();

            if (insertError) throw insertError;

            // Use the first uploaded gallery photo as the main profile picture.
            const { data: profile, error: profileError } = await supabaseAdmin
                .from('profiles')
                .select('profile_picture')
                .eq('id', userId)
                .single();

            if (profileError) throw profileError;

            if (!profile.profile_picture) {
                const { error: updateError } = await supabaseAdmin
                    .from('profiles')
                    .update({
                        profile_picture: imageUrl,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', userId);

                if (updateError) throw updateError;
            }

            return res.status(201).json({
                success: true,
                message: 'Photo uploaded successfully.',
                photo
            });

        } catch (error) {
            console.error('Profile photo upload error:', error.message);

            if (uploadedPath) {
                await supabaseAdmin.storage
                    .from('profile-photos')
                    .remove([uploadedPath])
                    .catch(() => {});
            }

            return res.status(500).json({
                success: false,
                message: 'Unable to upload your photo.'
            });
        }
    }
);


// Get a member's profile photo gallery
app.get('/api/profile/photos/:userId', requireAuth, async (req, res) => {
    try {
        const { userId } = req.params;

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('id, account_status')
            .eq('id', userId)
            .maybeSingle();

        if (profileError) throw profileError;

        if (
            !profile ||
            (profile.account_status !== 'Active' && userId !== req.user.id)
        ) {
            return res.status(404).json({
                success: false,
                message: 'Member profile not found.'
            });
        }

        const { data: photos, error } = await supabaseAdmin
            .from('profile_photos')
            .select('id, user_id, image_url, created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        return res.json({
            success: true,
            photos: photos || []
        });

    } catch (error) {
        console.error('Load profile photos error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load profile photos.'
        });
    }
});


// Delete a photo belonging to the authenticated member
app.delete('/api/profile/photos/:photoId', requireAuth, async (req, res) => {
    try {
        const { photoId } = req.params;
        const userId = req.user.id;

        const { data: photo, error: photoError } = await supabaseAdmin
            .from('profile_photos')
            .select('id, user_id, storage_path, image_url')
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

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('profile_picture')
            .eq('id', userId)
            .single();

        if (profileError) throw profileError;

        const { error: deleteError } = await supabaseAdmin
            .from('profile_photos')
            .delete()
            .eq('id', photoId)
            .eq('user_id', userId);

        if (deleteError) throw deleteError;

        // If this was the main photo, choose another gallery photo.
        if (profile.profile_picture === photo.image_url) {
            const { data: remainingPhotos, error: remainingError } = await supabaseAdmin
                .from('profile_photos')
                .select('image_url')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(1);

            if (remainingError) throw remainingError;

            const nextPhoto = remainingPhotos?.[0]?.image_url || null;

            const { error: updateError } = await supabaseAdmin
                .from('profiles')
                .update({
                    profile_picture: nextPhoto,
                    updated_at: new Date().toISOString()
                })
                .eq('id', userId);

            if (updateError) throw updateError;
        }

        const { error: storageError } = await supabaseAdmin.storage
            .from('profile-photos')
            .remove([photo.storage_path]);

        if (storageError) {
            console.error('Deleted photo storage cleanup error:', storageError.message);
        }

        return res.json({
            success: true,
            message: 'Photo deleted successfully.'
        });

    } catch (error) {
        console.error('Delete profile photo error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete this photo.'
        });
    }
});


// Set one of the member's gallery photos as their main profile picture
app.put('/api/profile/photos/:photoId/primary', requireAuth, async (req, res) => {
    try {
        const { photoId } = req.params;
        const userId = req.user.id;

        const { data: photo, error: photoError } = await supabaseAdmin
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

        const { error: updateError } = await supabaseAdmin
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
        console.error('Set primary profile photo error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update your main photo.'
        });
    }
});

app.get('/api/discover', requireAuth, async (req, res) => {
    try {
        // =========================================
        // 1. GET THE CURRENT MEMBER'S PROFILE
        // =========================================

        const { data: currentProfile, error: profileError } =
            await req.supabase
                .from('profiles')
                .select('gender')
                .eq('id', req.user.id)
                .maybeSingle();

        if (profileError) {
            console.error('Discover current profile error:', profileError.message);

            return res.status(500).json({
                success: false,
                message: 'Could not identify your profile.'
            });
        }

        if (!currentProfile) {
            return res.status(404).json({
                success: false,
                message: 'Your profile could not be found.'
            });
        }

        // =========================================
        // 2. READ FILTERS FROM THE FRONTEND
        // =========================================

        const requestedGender = String(req.query.gender || '')
            .trim()
            .toLowerCase();

        const country = String(req.query.country || '').trim();

        const minAgeValue = req.query.minAge;
        const maxAgeValue = req.query.maxAge;

        let minAge = null;
        let maxAge = null;

        if (minAgeValue !== undefined && minAgeValue !== '') {
            minAge = Number(minAgeValue);

            if (!Number.isInteger(minAge) || minAge < 18 || minAge > 120) {
                return res.status(400).json({
                    success: false,
                    message: 'Minimum age must be between 18 and 120.'
                });
            }
        }

        if (maxAgeValue !== undefined && maxAgeValue !== '') {
            maxAge = Number(maxAgeValue);

            if (!Number.isInteger(maxAge) || maxAge < 18 || maxAge > 120) {
                return res.status(400).json({
                    success: false,
                    message: 'Maximum age must be between 18 and 120.'
                });
            }
        }

        if (minAge !== null && maxAge !== null && minAge > maxAge) {
            return res.status(400).json({
                success: false,
                message: 'Minimum age cannot be greater than maximum age.'
            });
        }

        // =========================================
        // 3. DETERMINE DEFAULT DISCOVER GENDER
        // =========================================

        let targetGender = null;

        if (requestedGender) {
            if (['men', 'male', 'man'].includes(requestedGender)) {
                targetGender = 'Male';
            } else if (['women', 'female', 'woman'].includes(requestedGender)) {
                targetGender = 'Female';
            } else if (['everyone', 'all'].includes(requestedGender)) {
                targetGender = null;
            } else {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid gender filter.'
                });
            }
        } else {
            const memberGender = String(currentProfile.gender || '')
                .trim()
                .toLowerCase();

            if (['male', 'man'].includes(memberGender)) {
                targetGender = 'Female';
            } else if (['female', 'woman'].includes(memberGender)) {
                targetGender = 'Male';
            }
        }

        // =========================================
        // 4. BUILD THE DISCOVER QUERY
        // =========================================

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
            .eq('account_status', 'Active')
            .neq('id', req.user.id);

        // Gender filter
        if (targetGender) {
            query = query.eq('gender', targetGender);
        }

        // Country filter
        if (country) {
            if (country.length > 100) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid country filter.'
                });
            }

            query = query.eq('country', country);
        }

        // Minimum age
        if (minAge !== null) {
            query = query.gte('age', minAge);
        }

        // Maximum age
        if (maxAge !== null) {
            query = query.lte('age', maxAge);
        }

        // Fetch profiles
        const { data: profiles, error } = await query
            .order('created_at', { ascending: false })
            .limit(60);

        if (error) {
            console.error('Discover profiles error:', error.message);

            return res.status(500).json({
                success: false,
                message: 'Could not load member profiles.'
            });
        }

        // =========================================
        // 5. LOAD MEMBER GALLERY PHOTOS
        // =========================================

        const userIds = (profiles || []).map(profile => profile.id);

        const photosByUser = {};

        if (userIds.length > 0) {
            const { data: photos, error: photosError } = await supabaseAdmin
                .from('profile_photos')
                .select('id, user_id, image_url, created_at')
                .in('user_id', userIds)
                .order('created_at', { ascending: false });

            if (photosError) {
                console.error('Discover gallery error:', photosError.message);
                throw photosError;
            }

            (photos || []).forEach(photo => {
                if (!photosByUser[photo.user_id]) {
                    photosByUser[photo.user_id] = [];
                }

                photosByUser[photo.user_id].push({
                    id: photo.id,
                    image_url: photo.image_url,
                    created_at: photo.created_at
                });
            });
        }

        // =========================================
        // 6. PREPARE FINAL RESULTS
        // =========================================

        const usersWithPhotos = (profiles || []).map(profile => ({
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

app.get('/api/my-matches/:userId', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;

        if (req.params.userId !== userId) {
            return res.status(403).json({
                success: false,
                message: 'You cannot access another member matches.'
            });
        }

        const { data: requests, error: requestsError } = await req.supabase
            .from('match_requests')
            .select('id, sender_id, receiver_id, status, created_at, updated_at')
            .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
            .order('created_at', { ascending: false });

        if (requestsError) throw requestsError;

        if (!requests || requests.length === 0) {
            return res.json([]);
        }

        const profileIds = [...new Set(
            requests.flatMap(request => [
                request.sender_id,
                request.receiver_id
            ])
        )];

        const { data: profiles, error: profilesError } = await req.supabase
            .from('profiles')
            .select('id, full_name, age, country, occupation, interests, profile_picture, membership')
            .in('id', profileIds);

        if (profilesError) throw profilesError;

        const profileMap = new Map(
            (profiles || []).map(profile => [profile.id, {
                _id: profile.id,
                fullName: profile.full_name || 'Member',
                age: profile.age,
                country: profile.country,
                occupation: profile.occupation,
                interests: profile.interests,
                hobbies: profile.interests,
                interest: profile.interests,
                profilePicture: profile.profile_picture,
                membership: profile.membership || 'Free'
            }])
        );

        // Keep only one request per connected member.
        // Accepted takes priority over pending, and pending over rejected.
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

            const existing = uniqueRequests.get(otherMemberId);

            const currentPriority =
                statusPriority[String(request.status || '').toLowerCase()] || 0;

            const existingPriority = existing
                ? statusPriority[String(existing.status || '').toLowerCase()] || 0
                : -1;

            if (!existing || currentPriority > existingPriority) {
                uniqueRequests.set(otherMemberId, request);
            }
        }

        const result = Array.from(uniqueRequests.values()).map(request => ({
            _id: request.id,
            id: request.id,
            sender_id: request.sender_id,
            receiver_id: request.receiver_id,
            sender: profileMap.get(request.sender_id) || null,
            receiver: profileMap.get(request.receiver_id) || null,
            status: request.status,
            createdAt: request.created_at,
            updatedAt: request.updated_at
        }));

        return res.json(result);

    } catch (error) {
        console.error('Load matches error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load matches.'
        });
    }
});

app.post('/api/match-request', requireAuth, async (req, res) => {
    try {
        const receiverId = String(
            req.body.receiverId || req.body.receiver_id || ''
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

        const { data: existing, error: lookupError } = await req.supabase
            .from('match_requests')
            .select('id')
            .eq('sender_id', senderId)
            .eq('receiver_id', receiverId)
            .eq('status', 'pending')
            .limit(1);

        if (lookupError) throw lookupError;

        if (existing && existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'You have already sent a pending request.'
            });
        }

        const { data: request, error } = await req.supabase
            .from('match_requests')
            .insert({
                sender_id: senderId,
                receiver_id: receiverId,
                status: 'pending'
            })
            .select('id, sender_id, receiver_id, status, created_at')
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

        // Create a notification for the receiving member.
        // Notification failure must not undo a successfully created request.
        const { error: notificationError } = await supabaseAdmin
            .from('notifications')
            .insert({
                user_id: receiverId,
                sender_id: senderId,
                target_id: request.id,
                title: 'New Match Request',
                message: 'Someone sent you a match request. Open My Matches to respond.',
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
        console.error('Match request error:', error);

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
            console.error('Match request response error:', error);

            return res.status(400).json({
                success: false,
                message: error.message || 'Unable to process this match request.'
            });
        }

        return res.json(data || {
            success: true,
            request_id: requestId,
            status: decision
        });

    } catch (error) {
        console.error('Match request response failed:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to process this match request.'
        });
    }
});


// ==================== VIP & PAYSTACK API ====================

const PAYSTACK_CALLBACK_URL =
    process.env.PAYSTACK_CALLBACK_URL ||
    'http://127.0.0.1:5500/payment-callback.html';

async function verifyPaystackTransaction(reference) {
    const verifyResponse = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
                'Content-Type': 'application/json'
            }
        }
    );

    const result = await verifyResponse.json();

    if (
        !verifyResponse.ok ||
        result.status !== true ||
        result.data?.status !== 'success' ||
        result.data?.reference !== reference ||
        Number(result.data?.amount) !== VIP_PRICE_USD_CENTS ||
        result.data?.currency !== 'USD'
    ) {
        throw new Error('Paystack transaction verification failed.');
    }

    return result.data;
}

async function activateVerifiedVipPayment(reference, transaction) {
    // The existing pending payment row is the source of truth.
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
        Number(payment.amount) !== 15 ||
        payment.currency !== 'USD'
    ) {
        throw new Error('Unexpected payment record amount or currency.');
    }

    // Call the atomic database function.
    const { data: activation, error: activationError } =
        await supabaseAdmin.rpc('activate_vip_payment', {
            p_reference: reference,
            p_provider_transaction_id:
                transaction.id != null ? String(transaction.id) : null,
            p_verified_at:
                transaction.paid_at || new Date().toISOString()
        });

    if (activationError) throw activationError;

    if (!activation?.success) {
        throw new Error('VIP activation was not confirmed.');
    }

    // Refresh the authoritative membership status.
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

        return res.json({
            success: true,
            ...status,
            features: {
                canMessageAnyone: status.isVip,
                canSeeLikes: status.isVip
            }
        });
    } catch (err) {
        console.error('VIP status error:', err.message);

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

        const reference =
            `gc_vip_${req.user.id}_${crypto.randomUUID()}`;

        // Create our pending payment record first.
        const { error: insertError } = await supabaseAdmin
            .from('payments')
            .insert({
                user_id: req.user.id,
                provider: 'paystack',
                reference,
                amount: 15.00,
                currency: 'USD',
                status: 'pending'
            });

        if (insertError) throw insertError;

        const paystackResponse = await fetch(
            'https://api.paystack.co/transaction/initialize',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    email: req.user.email,
                    amount: VIP_PRICE_USD_CENTS,
                    currency: 'USD',
                    reference,
                    callback_url: PAYSTACK_CALLBACK_URL,
                    metadata: {
                        plan: 'vip_60_days'
                    }
                })
            }
        );

        const payload = await paystackResponse.json();

        if (
            !paystackResponse.ok ||
            payload.status !== true ||
            !payload.data?.authorization_url
        ) {
            await supabaseAdmin
                .from('payments')
                .update({ status: 'failed' })
                .eq('reference', reference)
                .eq('status', 'pending');

            return res.status(400).json({
                success: false,
                message: payload.message || 'Paystack initialization failed.'
            });
        }

        return res.json({
            success: true,
            reference,
            authorizationUrl: payload.data.authorization_url,
            accessCode: payload.data.access_code
        });

    } catch (err) {
        console.error('Paystack initialization error:', err.message);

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

        if (!reference || reference.length > 150) {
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

            return res.json({
                success: true,
                duplicate: true,
                ...status
            });
        }

        if (payment.status !== 'pending') {
            return res.status(400).json({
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

        return res.json({
            success: true,
            activated: true,
            duplicate: result.duplicate,
            ...result.membership
        });

    } catch (err) {
        console.error('VIP payment verification error:', err.message);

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

        if (!PAYSTACK_SECRET_KEY || !signature || !req.rawBody) {
            return res.status(401).json({
                received: false,
                message: 'Invalid webhook signature.'
            });
        }

        const expected = crypto
            .createHmac('sha512', PAYSTACK_SECRET_KEY)
            .update(req.rawBody)
            .digest('hex');

        const suppliedBuffer = Buffer.from(String(signature), 'utf8');
        const expectedBuffer = Buffer.from(expected, 'utf8');

        if (
            suppliedBuffer.length !== expectedBuffer.length ||
            !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)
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

        if (!reference) {
            return res.status(200).json({ received: true });
        }

        // Independently verify the transaction with Paystack.
        const transaction = await verifyPaystackTransaction(reference);

        // The pending database record determines the member.
        await activateVerifiedVipPayment(reference, transaction);

        return res.status(200).json({
            received: true,
            activated: true
        });

    } catch (err) {
        console.error('Paystack webhook error:', err.message);

        return res.status(500).json({
            received: false,
            message: 'Webhook processing failed.'
        });
    }
});


// ==================== POSTS, STORIES, EVENTS, NOTIFICATIONS, LIKES ====================

app.post(
    '/api/posts/upload',
    requireAuth,
    (req, res, next) => {
        uploadPostImage.single('image')(req, res, (error) => {
            if (error) {
                const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
                return res.status(status).json({
                    success: false,
                    message: error.message || 'Invalid image upload.'
                });
            }
            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;

        try {
            const text = String(req.body.text || '').trim();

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
                const extensions = {
                    'image/jpeg': 'jpg',
                    'image/png': 'png',
                    'image/webp': 'webp',
                    'image/gif': 'gif'
                };

                const extension = extensions[req.file.mimetype];

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported image format.'
                    });
                }

                uploadedPath = `${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin
                    .storage
                    .from('post-media')
                    .upload(uploadedPath, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                const { data: publicData } = supabaseAdmin
                    .storage
                    .from('post-media')
                    .getPublicUrl(uploadedPath);

                imageUrl = publicData.publicUrl;
            }

            const { data: post, error: postError } = await req.supabase
                .from('posts')
                .insert({
                    user_id: req.user.id,
                    text,
                    image_url: imageUrl
                })
                .select('id, user_id, text, image_url, created_at')
                .single();

            if (postError) throw postError;

            return res.status(201).json({
                success: true,
                message: 'Your post has been shared.',
                post
            });
        } catch (error) {
            console.error('Create post error:', error.message);

            if (uploadedPath) {
                await supabaseAdmin.storage
                    .from('post-media')
                    .remove([uploadedPath])
                    .catch(() => {});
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
        const { data: posts, error: postsError } = await req.supabase
            .from('posts')
            .select('id, user_id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(100);

        if (postsError) throw postsError;

        const postRows = posts || [];

        if (!postRows.length) {
            return res.json([]);
        }

        const postIds = postRows.map(post => post.id);
        const userIds = [...new Set(postRows.map(post => post.user_id))];

        const [
            { data: profiles, error: profilesError },
            { data: likes, error: likesError },
            { data: comments, error: commentsError }
        ] = await Promise.all([
            req.supabase
                .from('profiles')
                .select('id, full_name, profile_picture')
                .in('id', userIds),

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

        if (profilesError) throw profilesError;
        if (likesError) throw likesError;
        if (commentsError) throw commentsError;

        const profileMap = new Map(
            (profiles || []).map(profile => [profile.id, profile])
        );

        const result = postRows.map(post => {
            const author = profileMap.get(post.user_id) || {};

            const postLikes = (likes || [])
                .filter(like => like.post_id === post.id)
                .map(like => ({ userId: like.user_id }));

            const postComments = (comments || [])
                .filter(comment => comment.post_id === post.id)
                .map(comment => {
                    const commenter = profileMap.get(comment.user_id) || {};

                    return {
                        _id: comment.id,
                        text: comment.text,
                        userId: comment.user_id,
                        fullName: commenter.full_name || 'Member',
                        profilePicture: commenter.profile_picture || null,
                        createdAt: comment.created_at
                    };
                });

            return {
                _id: post.id,
                userId: post.user_id,
                fullName: author.full_name || 'Community Member',
                profilePicture: author.profile_picture || null,
                text: post.text || '',
                image: post.image_url || null,
                createdAt: post.created_at,
                likes: postLikes,
                comments: postComments
            };
        });

        return res.json(result);
    } catch (error) {
        console.error('Load community posts error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load community posts.'
        });
    }
});


// ======================================
// ADMIN ANNOUNCEMENTS / FEED
// ======================================

// Load announcements
app.get('/api/admin/feed', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('admin_announcements')
            .select('id, admin_id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) throw error;

        return res.json({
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
                const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;

                return res.status(status).json({
                    success: false,
                    message: error.message || 'Invalid announcement image.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;

        try {
            const text = String(req.body.text || '').trim();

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
                const extensions = {
                    'image/jpeg': 'jpg',
                    'image/png': 'png',
                    'image/webp': 'webp',
                    'image/gif': 'gif'
                };

                const extension = extensions[req.file.mimetype];

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported announcement image format.'
                    });
                }

                uploadedPath =
                    `announcements/${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin
                    .storage
                    .from('post-media')
                    .upload(uploadedPath, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                const { data: publicData } = supabaseAdmin
                    .storage
                    .from('post-media')
                    .getPublicUrl(uploadedPath);

                imageUrl = publicData.publicUrl;
            }

            const { data: announcement, error: insertError } =
                await supabaseAdmin
                    .from('admin_announcements')
                    .insert({
                        admin_id: req.user.id,
                        text,
                        image_url: imageUrl
                    })
                    .select('id, admin_id, text, image_url, created_at')
                    .single();

            if (insertError) throw insertError;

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
            if (uploadedPath) {
                await supabaseAdmin.storage
                    .from('post-media')
                    .remove([uploadedPath])
                    .catch(() => {});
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
            .select('id, admin_id, text, image_url, created_at')
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) throw error;

        return res.json({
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
            const id = req.params.id;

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

            const { error: deleteError } = await supabaseAdmin
                .from('admin_announcements')
                .delete()
                .eq('id', id);

            if (deleteError) throw deleteError;

            // Remove the stored image when it belongs to our post-media bucket.
            if (announcement.image_url) {
                try {
                    const imagePath = new URL(announcement.image_url).pathname;
                    const marker = '/storage/v1/object/public/post-media/';

                    const markerIndex = imagePath.indexOf(marker);

                    if (markerIndex !== -1) {
                        const storagePath = decodeURIComponent(
                            imagePath.slice(markerIndex + marker.length)
                        );

                        if (storagePath) {
                            await supabaseAdmin.storage
                                .from('post-media')
                                .remove([storagePath]);
                        }
                    }
                } catch (storageError) {
                    console.error(
                        'Announcement image cleanup error:',
                        storageError.message
                    );
                }
            }

            return res.json({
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

        const userId = req.user.id;

        const { data: existing, error: lookupError } = await req.supabase
            .from('post_likes')
            .select('id')
            .eq('post_id', postId)
            .eq('user_id', userId)
            .limit(1);

        if (lookupError) throw lookupError;

        let liked;

        if (existing && existing.length > 0) {
            const { error } = await req.supabase
                .from('post_likes')
                .delete()
                .eq('post_id', postId)
                .eq('user_id', userId);

            if (error) throw error;
            liked = false;
        } else {
            const { error } = await req.supabase
                .from('post_likes')
                .insert({
                    post_id: postId,
                    user_id: userId
                });

            if (error) throw error;
            liked = true;
        }

        const { count, error: countError } = await req.supabase
            .from('post_likes')
            .select('id', { count: 'exact', head: true })
            .eq('post_id', postId);

        if (countError) throw countError;

        return res.json({
            success: true,
            liked,
            likes: count || 0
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
        uploadPostImage.single('image')(req, res, (error) => {
            if (error) {
                const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
                return res.status(status).json({
                    success: false,
                    message: error.message || 'Invalid story image.'
                });
            }
            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;

        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select an image for your story.'
                });
            }

            const caption = String(req.body.caption || '').trim();

            if (caption.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Story caption cannot exceed 500 characters.'
                });
            }

            const extensions = {
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'image/webp': 'webp',
                'image/gif': 'gif'
            };

            const extension = extensions[req.file.mimetype];

            if (!extension) {
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported story image format.'
                });
            }

            uploadedPath = `${req.user.id}/${crypto.randomUUID()}.${extension}`;

            const { error: uploadError } = await supabaseAdmin
                .storage
                .from('story-media')
                .upload(uploadedPath, req.file.buffer, {
                    contentType: req.file.mimetype,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: publicData } = supabaseAdmin
                .storage
                .from('story-media')
                .getPublicUrl(uploadedPath);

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

            return res.status(201).json({
                success: true,
                message: 'Story uploaded successfully.',
                story
            });
        } catch (error) {
            if (uploadedPath) {
                await supabaseAdmin.storage
                    .from('story-media')
                    .remove([uploadedPath])
                    .catch(() => {});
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

            // Find the post before deleting it.
            const { data: post, error: lookupError } = await supabaseAdmin
                .from('posts')
                .select('id, image_url')
                .eq('id', postId)
                .maybeSingle();

            if (lookupError) throw lookupError;

            if (!post) {
                return res.status(404).json({
                    success: false,
                    message: 'Post not found.'
                });
            }

            // Delete the post. Related records should follow the
            // foreign-key cascade configured in the database.
            const { error: deleteError } = await supabaseAdmin
                .from('posts')
                .delete()
                .eq('id', postId);

            if (deleteError) throw deleteError;

            // Clean up the image if it belongs to our post-media bucket.
            if (post.image_url) {
                try {
                    const imagePath = new URL(post.image_url).pathname;
                    const marker = '/storage/v1/object/public/post-media/';
                    const markerIndex = imagePath.indexOf(marker);

                    if (markerIndex !== -1) {
                        const storagePath = decodeURIComponent(
                            imagePath.slice(markerIndex + marker.length)
                        );

                        if (storagePath) {
                            const { error: storageError } =
                                await supabaseAdmin.storage
                                    .from('post-media')
                                    .remove([storagePath]);

                            if (storageError) {
                                console.error(
                                    'Post image cleanup error:',
                                    storageError.message
                                );
                            }
                        }
                    }
                } catch (storageError) {
                    console.error(
                        'Post image cleanup error:',
                        storageError.message
                    );
                }
            }

            return res.json({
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

        if (!stories || stories.length === 0) {
            return res.json([]);
        }

        const userIds = [...new Set(stories.map(story => story.user_id))];

        const { data: profiles, error: profilesError } = await req.supabase
            .from('profiles')
            .select('id, full_name, profile_picture')
            .in('id', userIds);

        if (profilesError) throw profilesError;

        const profileMap = new Map(
            (profiles || []).map(profile => [profile.id, profile])
        );

        const result = stories.map(story => {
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
        });

        return res.json(result);
    } catch (error) {
        console.error('Load stories error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load community stories.'
        });
    }
});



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
                const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;

                return res.status(status).json({
                    success: false,
                    message: error.message || 'Invalid event image.'
                });
            }

            next();
        });
    },
    async (req, res) => {
        let uploadedPath = null;

        try {
            const title = String(req.body.title || '').trim();
            const location = String(req.body.location || '').trim();
            const description = String(req.body.description || '').trim();
            const date = new Date(req.body.date);

            if (!title || !location || !description || !req.body.date) {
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

            if (Number.isNaN(date.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event date.'
                });
            }

            let imageUrl = null;

            if (req.file) {
                const extensions = {
                    'image/jpeg': 'jpg',
                    'image/png': 'png',
                    'image/webp': 'webp',
                    'image/gif': 'gif'
                };

                const extension = extensions[req.file.mimetype];

                if (!extension) {
                    return res.status(400).json({
                        success: false,
                        message: 'Unsupported event image format.'
                    });
                }

                uploadedPath =
                    `events/${req.user.id}/${crypto.randomUUID()}.${extension}`;

                const { error: uploadError } = await supabaseAdmin
                    .storage
                    .from('post-media')
                    .upload(uploadedPath, req.file.buffer, {
                        contentType: req.file.mimetype,
                        upsert: false
                    });

                if (uploadError) throw uploadError;

                const { data: publicData } = supabaseAdmin
                    .storage
                    .from('post-media')
                    .getPublicUrl(uploadedPath);

                imageUrl = publicData.publicUrl;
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

            // Notify all members about the new event.
            try {
                const { data: memberProfiles, error: profilesError } =
                    await supabaseAdmin
                        .from('profiles')
                        .select('id');

                if (profilesError) throw profilesError;

                const eventMessage =
                    `${event.title} — ${event.location}. ` +
                    `Event date: ${new Date(event.event_date).toLocaleString('en-US', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'UTC'
                    })}`;

                const notificationRows = (memberProfiles || [])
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

                for (let i = 0; i < notificationRows.length; i += 500) {
                    const batch = notificationRows.slice(i, i + 500);

                    const { error: notificationError } = await supabaseAdmin
                        .from('notifications')
                        .insert(batch);

                    if (notificationError) throw notificationError;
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
            if (uploadedPath) {
                await supabaseAdmin.storage
                    .from('post-media')
                    .remove([uploadedPath])
                    .catch(() => {});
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

            const { data: event, error: lookupError } = await supabaseAdmin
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

            const { error: deleteError } = await supabaseAdmin
                .from('events')
                .delete()
                .eq('id', eventId);

            if (deleteError) throw deleteError;

            if (event.image_url) {
                try {
                    const imagePath = new URL(event.image_url).pathname;
                    const marker = '/storage/v1/object/public/post-media/';
                    const markerIndex = imagePath.indexOf(marker);

                    if (markerIndex !== -1) {
                        const storagePath = decodeURIComponent(
                            imagePath.slice(markerIndex + marker.length)
                        );

                        if (storagePath) {
                            const { error: storageError } =
                                await supabaseAdmin.storage
                                    .from('post-media')
                                    .remove([storagePath]);

                            if (storageError) {
                                console.error(
                                    'Event image cleanup error:',
                                    storageError.message
                                );
                            }
                        }
                    }
                } catch (storageError) {
                    console.error(
                        'Event image cleanup error:',
                        storageError.message
                    );
                }
            }

            return res.json({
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
            .order('event_date', { ascending: true });

        if (error) throw error;

        return res.json((events || []).map(event => ({
            id: event.id,
            title: event.title,
            location: event.location,
            date: event.event_date,
            description: event.description || '',
            image: event.image_url || '',
            attendees: 0
        })));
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
        if (req.params.userId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: 'You cannot access another member notifications.'
            });
        }

        // Recalculate VIP using active subscriptions and expiry.
        const vipStatus = await syncUserVipMembership(req.user.id);
        const isVip = vipStatus.isVip === true;

        // Return notification history, including already-read notifications.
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

        // Only VIP members may retrieve liker profile information.
        const likerIds = isVip
            ? [...new Set(
                rows
                    .filter(n => String(n.type || '').toLowerCase() === 'like')
                    .map(n => n.sender_id)
                    .filter(id => id && UUID_RE.test(id))
            )]
            : [];

        let likerProfiles = {};

        if (likerIds.length > 0) {
            const { data: profiles, error: profilesError } =
                await supabaseAdmin
                    .from('profiles')
                    .select('id, full_name, profile_picture')
                    .in('id', likerIds);

            if (profilesError) throw profilesError;

            likerProfiles = Object.fromEntries(
                (profiles || []).map(profile => [
                    profile.id,
                    {
                        id: profile.id,
                        fullName: profile.full_name || 'Member',
                        profilePicture: profile.profile_picture || null
                    }
                ])
            );
        }

        const safeNotifications = rows.map(notification => {
            const type = String(notification.type || 'general')
                .toLowerCase();

            const result = {
                id: notification.id,
                title: notification.title,
                message: notification.message,
                type,
                is_read: notification.is_read,
                created_at: notification.created_at
            };

            if (type === 'like') {
                if (isVip) {
                    result.sender = likerProfiles[notification.sender_id] || null;
                    result.target_id = notification.sender_id;
                } else {
                    // Never return liker identity or identifying text to Free members.
                    result.title = 'Someone liked you';
                    result.message = 'Upgrade to VIP to see who liked you.';
                }

                return result;
            }

            // Match requests link to My Matches using the request ID.
            if (type === 'request') {
                result.target_id = notification.target_id;
                return result;
            }

            // Other notification types retain their navigation target.
            result.target_id = notification.target_id || null;

            return result;
        });

        return res.json({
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


app.patch('/api/notifications/read-all', requireAuth, async (req, res) => {
    try {
        const { error } = await req.supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('user_id', req.user.id)
            .eq('is_read', false);

        if (error) throw error;
        return res.json({ success: true });
    } catch (err) {
        console.error('Mark all notifications read error:', err.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to mark notifications as read.'
        });
    }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req, res) => {
    try {
        const notifId = String(req.params.id || '').trim();
        if (!UUID_RE.test(notifId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid notification ID.'
            });
        }

        const { error } = await req.supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('id', notifId)
            .eq('user_id', req.user.id);

        if (error) throw error;
        return res.json({ success: true });
    } catch (err) {
        console.error('Mark notification read error:', err.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to update notification.'
        });
    }
});


app.post('/api/like', requireAuth, async (req, res) => {
    try {
        const targetId = String(
            req.body.targetId ||
            req.body.userId ||
            req.body.to_user ||
            req.body.toUser ||
            ''
        ).trim();

        if (!UUID_RE.test(targetId)) {
            return res.status(400).json({
                success: false,
                message: 'A valid member ID is required.'
            });
        }

        const senderId = req.user.id;

        if (senderId === targetId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot like your own profile.'
            });
        }

        const { data: existing, error: lookupError } = await req.supabase
            .from('likes')
            .select('id')
            .eq('from_user', senderId)
            .eq('to_user', targetId)
            .limit(1);

        if (lookupError) throw lookupError;

        if (existing && existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'You have already liked this member.'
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

        if (error) {
            if (error.code === '23505') {
                return res.status(409).json({
                    success: false,
                    message: 'You have already liked this member.'
                });
            }

            if (error.code === '42501') {
                return res.status(403).json({
                    success: false,
                    message: 'You do not have permission to like this member.'
                });
            }

            throw error;
        }

        // Create a notification for the member who received the like.
        // Identity visibility is controlled by the notifications GET endpoint.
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
                'Like notification error:',
                notificationError.message
            );
        }

        return res.status(201).json({
            success: true,
            message: 'Like sent successfully.',
            like
        });

    } catch (error) {
        console.error('Send like error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to send like.'
        });
    }
});


// ==================== MEMBER SUPPORT API ====================

app.get('/api/support/conversations', requireAuth, async (req, res) => {
    try {
        const { data, error } = await req.supabase
            .from('support_conversations')
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .eq('user_id', req.user.id)
            .order('updated_at', { ascending: false });

        if (error) throw error;

        return res.json({ success: true, conversations: data || [] });
    } catch (error) {
        console.error('Load support conversations error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support conversations.'
        });
    }
});

app.post('/api/support/conversations', requireAuth, async (req, res) => {
    try {
        const subject = String(req.body.subject || 'Support request').trim();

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
        console.error('Create support conversation error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to create support conversation.'
        });
    }
});

app.get('/api/support/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const { data, error } = await req.supabase
            .from('support_messages')
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .eq('conversation_id', req.params.id)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return res.json({ success: true, messages: data || [] });
    } catch (error) {
        console.error('Load support messages error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support messages.'
        });
    }
});

app.post('/api/support/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const message = String(req.body.message || '').trim();

        if (!message || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Message must be between 1 and 5000 characters.'
            });
        }

        const { data, error } = await req.supabase
            .from('support_messages')
            .insert({
                conversation_id: req.params.id,
                sender_id: req.user.id,
                message
            })
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            message: data
        });
    } catch (error) {
        console.error('Send support message error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to send support message. Check that the conversation is accessible.'
        });
    }
});


// ======================================
// ADMIN DASHBOARD STATISTICS
// ======================================

app.get('/api/admin/stats', requireAuth, requireAdmin, async (req, res) => {
    try {
        const onlineSince = new Date(
            Date.now() - 5 * 60 * 1000
        ).toISOString();

        const [
            totalResult,
            onlineResult,
            vipResult,
            bannedResult,
            supportResult
        ] = await Promise.all([
            supabaseAdmin
                .from('profiles')
                .select('id', { count: 'exact', head: true }),

            supabaseAdmin
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .gte('last_seen', onlineSince),

            supabaseAdmin
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('membership', 'VIP'),

            supabaseAdmin
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('account_status', 'banned'),

            supabaseAdmin
                .from('support_conversations')
                .select('id', { count: 'exact', head: true })
                .in('status', ['open', 'in_progress'])
        ]);

        const results = [
            totalResult,
            onlineResult,
            vipResult,
            bannedResult,
            supportResult
        ];

        const failed = results.find(result => result.error);

        if (failed) {
            throw failed.error;
        }

        return res.json({
            success: true,
            totalMembers: totalResult.count || 0,
            onlineMembers: onlineResult.count || 0,
            vipMembers: vipResult.count || 0,
            bannedMembers: bannedResult.count || 0,
            openSupport: supportResult.count || 0,
            openReports: null
        });

    } catch (error) {
        console.error('Admin statistics error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to load dashboard statistics.'
        });
    }
});

// ======================================
// ADMIN MEMBER MANAGEMENT
// ======================================

// Verify a member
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
            .update({
                verification_status: 'verified'
            })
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
        console.error('Admin verify member error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to verify member.'
        });
    }
});


// Ban a member
app.put('/api/admin/ban/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        if (userId === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'You cannot ban your own administrator account.'
            });
        }

        const { data: target, error: lookupError } =
            await supabaseAdmin.auth.admin.getUserById(userId);

        if (lookupError) throw lookupError;

        if (!target?.user) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.user.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be banned here.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update({
                account_status: 'banned'
            })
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
        console.error('Admin ban member error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to ban member.'
        });
    }
});


// Unban a member
app.put('/api/admin/unban/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        const { data: target, error: lookupError } =
            await supabaseAdmin.auth.admin.getUserById(userId);

        if (lookupError) throw lookupError;

        if (!target?.user) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.user.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be changed here.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update({
                account_status: 'active'
            })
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
        console.error('Admin unban member error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to unban member.'
        });
    }
});


// Permanently delete a member
app.delete('/api/admin/user/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;

        if (!UUID_RE.test(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid member ID.'
            });
        }

        if (userId === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'You cannot delete your own administrator account.'
            });
        }

        const { data: target, error: lookupError } =
            await supabaseAdmin.auth.admin.getUserById(userId);

        if (lookupError) throw lookupError;

        if (!target?.user) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        if (target.user.app_metadata?.role === 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be deleted here.'
            });
        }

        const { error: deleteError } =
            await supabaseAdmin.auth.admin.deleteUser(userId);

        if (deleteError) throw deleteError;

        return res.json({
            success: true,
            message: 'Member deleted successfully.'
        });

    } catch (error) {
        console.error('Admin delete member error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete member.'
        });
    }
});

// ==================== ADMIN MEMBERS & VIP API ====================

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('profiles')
            .select(`
                id,
                full_name,
                email,
                country,
                membership,
                verification_status,
                account_status,
                profile_picture,
                created_at
            `)
            .order('created_at', { ascending: false })
            .limit(500);

        if (error) throw error;

        const users = (data || []).map(user => ({
            _id: user.id,
            id: user.id,
            fullName: user.full_name || '',
            email: user.email || '',
            country: user.country || '',
            membership: user.membership || 'Free',
            verificationStatus: user.verification_status || 'pending',
            status: user.account_status || 'active',
            profilePicture: user.profile_picture || ''
        }));

        return res.json(users);
    } catch (error) {
        console.error('Admin members error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load members.'
        });
    }
});


// ======================================
// ADMIN VIP GRANT
// ======================================

app.post('/api/admin/vip/grant', requireAuth, requireAdmin, async (req, res) => {
    let createdSubscriptionId = null;

    try {
        const targetUserId = String(
            req.body.userId || req.body.targetUserId || ''
        ).trim();

        const requestedDays = Number(req.body.days || VIP_DURATION_DAYS);

        const days = Math.min(
            Math.max(Math.floor(requestedDays), 1),
            365
        );

        const reason = String(
            req.body.reason || 'Manual admin grant'
        ).trim().slice(0, 1000);

        if (!UUID_RE.test(targetUserId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid userId is required.'
            });
        }

        if (!Number.isFinite(requestedDays) || requestedDays < 1) {
            return res.status(400).json({
                success: false,
                message: 'VIP duration must be at least 1 day.'
            });
        }

        // Confirm the target member exists.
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
        const nowIso = now.toISOString();

        const expiresAt = new Date(
            now.getTime() + days * 86400000
        ).toISOString();

        // Create a manual admin subscription.
        const { data: sub, error: subError } = await supabaseAdmin
            .from('subscriptions')
            .insert({
                user_id: targetUserId,
                plan: 'vip_admin_grant',
                amount: 0,
                currency: 'USD',
                source: 'admin_grant',
                status: 'active',
                starts_at: nowIso,
                expires_at: expiresAt
            })
            .select('id, user_id, plan, amount, currency, source, status, starts_at, expires_at')
            .single();

        if (subError) throw subError;

        createdSubscriptionId = sub.id;

        // Record the administrator action using the actual table columns.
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

        // Recalculate the member's VIP status.
        const vipStatus = await syncUserVipMembership(targetUserId);

        // Notification is best-effort; it must not undo a successful grant.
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
            console.warn(
                'VIP grant notification error:',
                notificationError.message
            );
        }

        return res.json({
            success: true,
            message: 'VIP membership granted successfully.',
            subscription: sub,
            vipStatus
        });

    } catch (err) {
        console.error('Admin VIP grant error:', err.message);

        // Compensate if the subscription was created but a later step failed.
        if (createdSubscriptionId) {
            const { error: rollbackError } = await supabaseAdmin
                .from('subscriptions')
                .delete()
                .eq('id', createdSubscriptionId)
                .eq('source', 'admin_grant');

            if (rollbackError) {
                console.error(
                    'VIP grant rollback error:',
                    rollbackError.message
                );
            }
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to grant VIP. Please check the server logs.'
        });
    }
});


// ======================================
// ADMIN VIP REVOKE
// ======================================

app.post('/api/admin/vip/revoke', requireAuth, requireAdmin, async (req, res) => {
    try {
        const targetUserId = String(
            req.body.userId || req.body.targetUserId || ''
        ).trim();

        const reason = String(
            req.body.reason || 'Manual admin revocation'
        ).trim().slice(0, 1000);

        if (!UUID_RE.test(targetUserId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid userId is required.'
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

        // Only revoke active manual admin grants.
        // Paystack subscriptions remain untouched.
        const { data: activeGrants, error: lookupError } = await supabaseAdmin
            .from('subscriptions')
            .select('id')
            .eq('user_id', targetUserId)
            .eq('source', 'admin_grant')
            .eq('status', 'active');

        if (lookupError) throw lookupError;

        const grants = activeGrants || [];

        if (grants.length > 0) {
            const grantIds = grants.map(grant => grant.id);

            const { data: revokedRows, error: revokeError } = await supabaseAdmin
                .from('subscriptions')
                .update({ status: 'revoked' })
                .in('id', grantIds)
                .select('id');

            if (revokeError) throw revokeError;

            const revoked = revokedRows || [];

            // Write one audit record for every revoked subscription.
            const auditRows = revoked.map(grant => ({
                target_user_id: targetUserId,
                granted_by: req.user.id,
                subscription_id: grant.id,
                action: 'revoked',
                duration_days: null,
                notes: reason
            }));

            const { error: auditError } = await supabaseAdmin
                .from('vip_admin_audit')
                .insert(auditRows);

            if (auditError) {
                // Restore the subscriptions if audit recording fails.
                const { error: rollbackError } = await supabaseAdmin
                    .from('subscriptions')
                    .update({ status: 'active' })
                    .in('id', revoked.map(grant => grant.id));

                if (rollbackError) {
                    console.error(
                        'VIP revoke rollback error:',
                        rollbackError.message
                    );
                }

                throw auditError;
            }
        } else {
            // Record the revoke action even if no manual grant was active.
            const { error: auditError } = await supabaseAdmin
                .from('vip_admin_audit')
                .insert({
                    target_user_id: targetUserId,
                    granted_by: req.user.id,
                    subscription_id: null,
                    action: 'revoke',
                    duration_days: null,
                    notes: reason
                });

            if (auditError) throw auditError;
        }

        const vipStatus = await syncUserVipMembership(targetUserId);

        return res.json({
            success: true,
            message: 'Manual VIP grants revoked successfully.',
            revokedCount: grants.length,
            vipStatus
        });

    } catch (err) {
        console.error('Admin VIP revoke error:', err.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to revoke VIP. Please check the server logs.'
        });
    }
});


// ==================== ADMIN SUPPORT API ====================

app.get('/api/admin/support/conversations', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data: conversations, error } = await supabaseAdmin
            .from('support_conversations')
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .order('updated_at', { ascending: false })
            .limit(200);

        if (error) throw error;

        const userIds = [...new Set((conversations || []).map(item => item.user_id))];

        let profiles = [];
        if (userIds.length) {
            const result = await supabaseAdmin
                .from('profiles')
                .select('id, full_name, email, profile_picture')
                .in('id', userIds);

            if (result.error) throw result.error;
            profiles = result.data || [];
        }

        const profileMap = new Map(profiles.map(profile => [profile.id, profile]));

        return res.json({
            success: true,
            conversations: (conversations || []).map(item => ({
                ...item,
                member: profileMap.get(item.user_id) || null
            }))
        });
    } catch (error) {
        console.error('Admin load support conversations error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support conversations.'
        });
    }
});


// ======================================
// ADMIN REPORTS
// ======================================

// GET /api/admin/reports?status=open
app.get('/api/admin/reports', requireAuth, requireAdmin, async (req, res) => {
    try {
        const status = String(req.query.status || 'open').toLowerCase();

        const allowedStatuses = ['open', 'resolved', 'dismissed', 'all'];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid report status.'
            });
        }

        let query = supabaseAdmin
            .from('reports')
            .select(`
                id,
                reporter_id,
                reported_user_id,
                post_id,
                reason,
                details,
                status,
                reviewed_by,
                created_at,
                reviewed_at
            `)
            .order('created_at', { ascending: false });

        if (status !== 'all') {
            query = query.eq('status', status);
        }

        const { data: reports, error } = await query;

        if (error) {
            console.error('Admin reports fetch error:', error);
            return res.status(500).json({
                success: false,
                message: 'Unable to load reports.'
            });
        }

        // Collect reporter and reported-member IDs.
        const profileIds = [
            ...new Set(
                (reports || [])
                    .flatMap(report => [
                        report.reporter_id,
                        report.reported_user_id
                    ])
                    .filter(Boolean)
            )
        ];

        let profileMap = new Map();

        if (profileIds.length) {
            const { data: profiles, error: profileError } =
                await supabaseAdmin
                    .from('profiles')
                    .select('id, full_name')
                    .in('id', profileIds);

            if (profileError) {
                console.error('Report profile lookup error:', profileError);
                return res.status(500).json({
                    success: false,
                    message: 'Unable to load report member details.'
                });
            }

            profileMap = new Map(
                (profiles || []).map(profile => [
                    profile.id,
                    profile.full_name
                ])
            );
        }

        const formattedReports = (reports || []).map(report => ({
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
        }));

        return res.json({
            success: true,
            reports: formattedReports
        });

    } catch (error) {
        console.error('Admin reports error:', error);

        return res.status(500).json({
            success: false,
            message: 'Server error while loading reports.'
        });
    }
});


// PATCH /api/admin/reports/:id
app.patch('/api/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const reportId = req.params.id;
        const { status } = req.body || {};

        if (!UUID_RE.test(reportId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid report ID.'
            });
        }

        if (!['resolved', 'dismissed'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Status must be resolved or dismissed.'
            });
        }

        const { data: updatedReport, error } = await supabaseAdmin
            .from('reports')
            .update({
                status,
                reviewed_by: req.user.id,
                reviewed_at: new Date().toISOString()
            })
            .eq('id', reportId)
            .select('id, status, reviewed_by, reviewed_at')
            .maybeSingle();

        if (error) {
            console.error('Admin report update error:', error);

            return res.status(500).json({
                success: false,
                message: 'Unable to update report.'
            });
        }

        if (!updatedReport) {
            return res.status(404).json({
                success: false,
                message: 'Report not found.'
            });
        }

        return res.json({
            success: true,
            message: 'Report updated successfully.',
            report: updatedReport
        });

    } catch (error) {
        console.error('Admin report update error:', error);

        return res.status(500).json({
            success: false,
            message: 'Server error while updating report.'
        });
    }
});


// ======================================
// ADMIN CONTACT SETTINGS
// ======================================

// GET /api/admin/contact-details
app.get('/api/admin/contact-details', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('site_settings')
            .select('id, support_email, support_phone, updated_at')
            .eq('id', true)
            .maybeSingle();

        if (error) {
            console.error('Contact settings fetch error:', error);

            return res.status(500).json({
                success: false,
                message: 'Unable to load contact details.'
            });
        }

        return res.json({
            success: true,
            contact: data || {
                support_email: '',
                support_phone: ''
            }
        });

    } catch (error) {
        console.error('Contact settings error:', error);

        return res.status(500).json({
            success: false,
            message: 'Server error while loading contact details.'
        });
    }
});


// PUT /api/admin/contact-details
app.put('/api/admin/contact-details', requireAuth, requireAdmin, async (req, res) => {
    try {
        const email = String(req.body?.support_email || '').trim();
        const phone = String(req.body?.support_phone || '').trim();

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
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

        if (error) {
            console.error('Contact settings update error:', error);

            return res.status(500).json({
                success: false,
                message: 'Unable to save contact details.'
            });
        }

        return res.json({
            success: true,
            message: 'Support contact details saved.',
            contact: data
        });

    } catch (error) {
        console.error('Contact settings update error:', error);

        return res.status(500).json({
            success: false,
            message: 'Server error while saving contact details.'
        });
    }
});


app.get('/api/admin/support/conversations/:id/messages', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('support_messages')
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .eq('conversation_id', req.params.id)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return res.json({ success: true, messages: data || [] });
    } catch (error) {
        console.error('Admin load support messages error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load support messages.'
        });
    }
});

app.post('/api/admin/support/conversations/:id/messages', requireAuth, requireAdmin, async (req, res) => {
    try {
        const message = String(req.body.message || '').trim();

        if (!message || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Message must be between 1 and 5000 characters.'
            });
        }

        const conversationId = req.params.id;

        const { data: conversation, error: conversationError } = await supabaseAdmin
            .from('support_conversations')
            .select('id, status')
            .eq('id', conversationId)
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
                conversation_id: conversationId,
                sender_id: req.user.id,
                message
            })
            .select('id, conversation_id, sender_id, message, attachment_url, created_at')
            .single();

        if (error) throw error;

        await supabaseAdmin
            .from('support_conversations')
            .update({
                assigned_admin: req.user.id,
                status: conversation.status === 'resolved' ? 'open' : 'in_progress',
                updated_at: new Date().toISOString()
            })
            .eq('id', conversationId);

        return res.status(201).json({ success: true, message: data });
    } catch (error) {
        console.error('Admin send support reply error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to send support reply.'
        });
    }
});

app.patch('/api/admin/support/conversations/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const status = req.body.status;

        if (!['open', 'in_progress', 'resolved'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid support status.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('support_conversations')
            .update({
                status,
                assigned_admin: req.user.id,
                updated_at: new Date().toISOString()
            })
            .eq('id', req.params.id)
            .select('id, user_id, subject, status, assigned_admin, created_at, updated_at')
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({
                success: false,
                message: 'Support conversation not found.'
            });
        }

        return res.json({ success: true, conversation: data });
    } catch (error) {
        console.error('Admin update support conversation error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to update support conversation.'
        });
    }
});

// ==================== SUPABASE DIRECT MESSAGING API ====================

app.get('/api/messages-list/:userId', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;

        if (req.params.userId !== userId) {
            return res.status(403).json({
                success: false,
                message: 'You can only view your own conversations.'
            });
        }

        const { data: memberships, error: memberError } = await supabaseAdmin
            .from('conversation_members')
            .select('conversation_id')
            .eq('user_id', userId);

        if (memberError) throw memberError;

        const conversationIds = (memberships || []).map(x => x.conversation_id);

        if (!conversationIds.length) {
            return res.json([]);
        }

        const { data: conversations, error: conversationError } = await supabaseAdmin
            .from('conversations')
            .select('id, created_at, updated_at')
            .in('id', conversationIds)
            .order('updated_at', { ascending: false });

        if (conversationError) throw conversationError;

        const { data: participants, error: participantError } = await supabaseAdmin
            .from('conversation_members')
            .select('conversation_id, user_id')
            .in('conversation_id', conversationIds);

        if (participantError) throw participantError;

        const otherIds = [...new Set(
            (participants || [])
                .filter(x => x.user_id !== userId)
                .map(x => x.user_id)
        )];

        const { data: profiles, error: profileError } = otherIds.length
            ? await supabaseAdmin
                .from('profiles')
                .select('id, full_name, profile_picture, last_seen')
                .in('id', otherIds)
            : { data: [], error: null };

        if (profileError) throw profileError;

        const { data: messages, error: messageError } = await supabaseAdmin
            .from('messages')
            .select('id, conversation_id, sender_id, message, attachment_url, attachment_type, is_seen, created_at')
            .in('conversation_id', conversationIds)
            .order('created_at', { ascending: false })
            .limit(1000);

        if (messageError) throw messageError;

        const result = (conversations || []).map(conversation => {
            const members = (participants || []).filter(
                x => x.conversation_id === conversation.id
            );

            const other = members.find(x => x.user_id !== userId);
            const profile = (profiles || []).find(
                x => x.id === other?.user_id
            );

            const conversationMessages = (messages || []).filter(
                x => x.conversation_id === conversation.id
            );

            const latest = conversationMessages[0];

            const unread = conversationMessages.filter(
                x => x.sender_id !== userId && !x.is_seen
            ).length;

            return {
                _id: conversation.id,
                otherUserId: other?.user_id || '',
                fullName: profile?.full_name || 'Global Connect Member',
                profilePicture: profile?.profile_picture || '',
                lastMessage: latest?.message ||
                    (latest?.attachment_type === 'image' ? 'Photo' :
                     latest?.attachment_type === 'voice' ? 'Voice message' :
                     'Start chatting...'),
                time: latest?.created_at || conversation.updated_at,
                unread,
                seen: latest?.sender_id === userId && latest?.is_seen,
                online: false
            };
        });

        return res.json(result);
    } catch (error) {
        console.error('Load conversations error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load conversations.'
        });
    }
});

app.post('/api/conversations', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const otherUserId = String(req.body.other_user_id || '').trim();

        if (!otherUserId || otherUserId === userId) {
            return res.status(400).json({
                success: false,
                message: 'A valid recipient is required.'
            });
        }

        const { data: recipient, error: recipientError } = await supabaseAdmin
            .from('profiles')
            .select('id')
            .eq('id', otherUserId)
            .maybeSingle();

        if (recipientError) throw recipientError;

        if (!recipient) {
            return res.status(404).json({
                success: false,
                message: 'Member not found.'
            });
        }

        const gate = await canMessageMember(userId, otherUserId);
        if (!gate.allowed) {
            return res.status(gate.status).json({
                success: false,
                message: gate.message
            });
        }

        const { data: myMemberships, error: myError } = await supabaseAdmin
            .from('conversation_members')
            .select('conversation_id')
            .eq('user_id', userId);

        if (myError) throw myError;

        const myIds = (myMemberships || []).map(x => x.conversation_id);

        if (myIds.length) {
            const { data: existing, error: existingError } = await supabaseAdmin
                .from('conversation_members')
                .select('conversation_id, user_id')
                .in('conversation_id', myIds)
                .eq('user_id', otherUserId);

            if (existingError) throw existingError;

            if (existing && existing.length) {
                const existingId = existing[0].conversation_id;

                const { data: members, error: membersError } = await supabaseAdmin
                    .from('conversation_members')
                    .select('user_id')
                    .eq('conversation_id', existingId);

                if (membersError) throw membersError;

                if (
                    members.length === 2 &&
                    members.some(x => x.user_id === userId) &&
                    members.some(x => x.user_id === otherUserId)
                ) {
                    return res.json({
                        success: true,
                        conversation: { id: existingId },
                        existing: true
                    });
                }
            }
        }

        const { data: conversation, error: createError } = await supabaseAdmin
            .from('conversations')
            .insert({})
            .select('id')
            .single();

        if (createError) throw createError;

        const { error: membershipError } = await supabaseAdmin
            .from('conversation_members')
            .insert([
                { conversation_id: conversation.id, user_id: userId },
                { conversation_id: conversation.id, user_id: otherUserId }
            ]);

        if (membershipError) {
            await supabaseAdmin
                .from('conversations')
                .delete()
                .eq('id', conversation.id);

            throw membershipError;
        }

        return res.status(201).json({
            success: true,
            conversation,
            existing: false
        });
    } catch (error) {
        console.error('Create conversation error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to start conversation.'
        });
    }
});

app.get('/api/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const conversationId = req.params.id;

        const { data: membership, error: membershipError } = await supabaseAdmin
            .from('conversation_members')
            .select('conversation_id')
            .eq('conversation_id', conversationId)
            .eq('user_id', userId)
            .maybeSingle();

        if (membershipError) throw membershipError;

        if (!membership) {
            return res.status(403).json({
                success: false,
                message: 'You are not a participant in this conversation.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('messages')
            .select('id, conversation_id, sender_id, message, attachment_url, attachment_type, voice_duration, is_seen, created_at')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: true })
            .limit(1000);

        if (error) throw error;

        await supabaseAdmin
            .from('messages')
            .update({ is_seen: true })
            .eq('conversation_id', conversationId)
            .neq('sender_id', userId)
            .eq('is_seen', false);

        const messages = (data || []).map(x => ({
            ...x,
            _id: x.id,
            senderId: x.sender_id,
            createdAt: x.created_at,
            seen: x.is_seen,
            image: x.attachment_type === 'image' ? x.attachment_url : '',
            voice: x.attachment_type === 'voice' ? x.attachment_url : ''
        }));

        return res.json({
            success: true,
            messages
        });
    } catch (error) {
        console.error('Load chat messages error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load messages.'
        });
    }
});


app.post('/api/conversations/:id/messages', requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const conversationId = req.params.id;
        const message = String(req.body.message || '').trim();
        const attachmentUrl = String(req.body.attachment_url || '').trim();
        const attachmentType = String(req.body.attachment_type || 'text').trim();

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

        if (!message && !attachmentUrl) {
            return res.status(400).json({
                success: false,
                message: 'A message or attachment is required.'
            });
        }

        const { data: members, error: membersError } = await supabaseAdmin
            .from('conversation_members')
            .select('user_id')
            .eq('conversation_id', conversationId);

        if (membersError) throw membersError;

        if (!members || !members.some(x => x.user_id === userId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not a participant in this conversation.'
            });
        }

        for (const member of members) {
            if (member.user_id !== userId) {
                const gate = await canMessageMember(userId, member.user_id);

                if (!gate.allowed) {
                    return res.status(gate.status).json({
                        success: false,
                        message: gate.message
                    });
                }
            }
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
            .select('id, conversation_id, sender_id, message, attachment_url, attachment_type, voice_duration, is_seen, created_at')
            .single();

        if (error) throw error;

        // Update conversation activity.
        await supabaseAdmin
            .from('conversations')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', conversationId);

        // Notify the other conversation participants.
        const recipients = (members || [])
            .filter(member => member.user_id !== userId)
            .map(member => member.user_id);

        const notificationMessage = attachmentType === 'image'
            ? 'You received a photo.'
            : attachmentType === 'voice'
                ? 'You received a voice message.'
                : (message || 'You received a new message.');

        if (recipients.length > 0) {
            const notificationRows = recipients.map(recipientId => ({
                user_id: recipientId,
                sender_id: userId,
                target_id: conversationId,
                title: 'New Message',
                message: notificationMessage,
                type: 'message',
                is_read: false
            }));

            const { error: notificationError } = await supabaseAdmin
                .from('notifications')
                .insert(notificationRows);

            if (notificationError) {
                console.error(
                    'Message notification error:',
                    notificationError.message
                );
            }
        }

        return res.status(201).json({
            success: true,
            message: {
                ...data,
                _id: data.id,
                senderId: data.sender_id,
                createdAt: data.created_at,
                seen: data.is_seen,
                image: data.attachment_type === 'image' ? data.attachment_url : '',
                voice: data.attachment_type === 'voice' ? data.attachment_url : ''
            }
        });

    } catch (error) {
        console.error('Send chat message error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to send message.'
        });
    }
});


async function startServer() {
    try {
        await provisionAdminAccount();

        app.listen(PORT, () => {
            console.log(`Global Love Connect Supabase server running on port ${PORT}`);
            console.log('Supabase configuration loaded.');
        });
    } catch (error) {
        console.error('Server startup failed:', error.message);
        process.exit(1);
    }
}

startServer();
