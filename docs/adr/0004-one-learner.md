# 4. Exactly one GitHub account can log in

Login uses GitHub through Better Auth. The allowed numeric account ID comes from the environment. If it is missing or malformed, nobody can log in. The check runs when an account is created, when a login session is created, and in the access guard.

There is no test login in the app. Browser tests create a login session directly in their own throwaway database.
