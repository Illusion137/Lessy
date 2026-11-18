import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    dialect: 'sqlite',
    schema: './src/db/schema.ts',
    out: './drizzle',
    casing: 'snake_case',
    dbCredentials: { url: process.env.LESSY_DB_PATH ?? './data/lessy.db' }
});
