-- Intentional no-op after the test-database guard: VNPay Sandbox operations tables (005) are permanently retired. Restore from a logical backup if historical 005 audit tables must be recovered.
SET @forme_down_guard = IF(DATABASE() REGEXP '_test$' AND COALESCE(@FORME_ALLOW_TEST_DOWN, 0) = 1 AND COALESCE(@FORME_TEST_DATABASE, '') = DATABASE(), 'SELECT 1', 'SELECT * FROM forme_down_migration_requires_test_database');
PREPARE forme_down_guard FROM @forme_down_guard;
EXECUTE forme_down_guard;
DEALLOCATE PREPARE forme_down_guard;
