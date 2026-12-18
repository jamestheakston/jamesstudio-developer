-- Create RPC function to get connection summary grouped by origin
CREATE OR REPLACE FUNCTION get_connection_summary()
RETURNS TABLE (
    origin TEXT,
    request_count BIGINT,
    last_seen TIMESTAMP WITH TIME ZONE,
    user_agent TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        COALESCE(origin, 'Unknown') as origin,
        COUNT(*) as request_count,
        MAX(request_timestamp) as last_seen,
        (ARRAY_AGG(user_agent))[1] as user_agent
    FROM public.api_usage
    WHERE user_id = auth.uid()
    GROUP BY COALESCE(origin, 'Unknown')
    ORDER BY last_seen DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission
GRANT EXECUTE ON FUNCTION get_connection_summary() TO authenticated;
