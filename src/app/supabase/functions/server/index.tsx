import { Hono } from 'npm:hono';
import { cors } from 'npm:hono/cors';
import { logger } from 'npm:hono/logger';
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as kv from './kv_store.tsx';

interface FlowNode {
  id: string;
  type: 'title' | 'fact' | 'insight';
  content: string;
  topicId: string;
}

interface Session {
  id: string;
  title: string;
  createdAt: string;
  isActive: boolean;
  inputs: string[];
  nodes: FlowNode[];
  createdBy: string; // User identifier who created the session
  isPublic: boolean; // Whether the session is visible to other users
}

const app = new Hono();

app.use('*', cors({
  origin: '*',
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
}));

app.use('*', logger(console.log));

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

// Save session to database
app.post('/make-server-a0d800ba/save-session', async (c) => {
  try {
    const session = await c.req.json();
    
    if (!session || !session.id) {
      return c.json({ error: 'Session data with id is required' }, 400);
    }

    await kv.set(`session:${session.id}`, session);
    return c.json({ success: true });

  } catch (error) {
    console.log('Error saving session:', error);
    return c.json({ error: 'Internal server error during session save' }, 500);
  }
});

// Load session from database
app.get('/make-server-a0d800ba/load-session/:id', async (c) => {
  try {
    const sessionId = c.req.param('id');
    
    if (!sessionId) {
      return c.json({ error: 'Session ID is required' }, 400);
    }

    const session = await kv.get(`session:${sessionId}`);
    
    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    return c.json(session);

  } catch (error) {
    console.log('Error loading session:', error);
    return c.json({ error: 'Internal server error during session load' }, 500);
  }
});

// List all sessions
app.get('/make-server-a0d800ba/sessions', async (c) => {
  try {
    const sessions = await kv.getByPrefix('session:');
    return c.json(sessions || []);

  } catch (error) {
    console.log('Error listing sessions:', error);
    return c.json({ error: 'Internal server error during session listing' }, 500);
  }
});

// Load all sessions from database (alias for sessions endpoint)
app.get('/make-server-a0d800ba/sessions/all', async (c) => {
  try {
    const sessions = await kv.getByPrefix('session:');
    return c.json(sessions || []);

  } catch (error) {
    console.log('Error loading all sessions:', error);
    return c.json({ error: 'Internal server error during session listing' }, 500);
  }
});

// Delete session from database
app.delete('/make-server-a0d800ba/delete-session/:id', async (c) => {
  try {
    const sessionId = c.req.param('id');
    
    if (!sessionId) {
      return c.json({ error: 'Session ID is required' }, 400);
    }

    await kv.del(`session:${sessionId}`);
    return c.json({ success: true });

  } catch (error) {
    console.log('Error deleting session:', error);
    return c.json({ error: 'Internal server error during session deletion' }, 500);
  }
});

// Bulk delete sessions from database
app.post('/make-server-a0d800ba/delete-sessions-bulk', async (c) => {
  try {
    const { sessionIds } = await c.req.json();
    
    if (!sessionIds || !Array.isArray(sessionIds) || sessionIds.length === 0) {
      return c.json({ error: 'Session IDs array is required' }, 400);
    }

    let deletedCount = 0;
    for (const sessionId of sessionIds) {
      try {
        await kv.del(`session:${sessionId}`);
        deletedCount++;
      } catch (error) {
        console.warn(`Failed to delete session ${sessionId}:`, error);
      }
    }

    return c.json({ success: true, deletedCount });

  } catch (error) {
    console.log('Error during bulk delete:', error);
    return c.json({ error: 'Internal server error during bulk deletion' }, 500);
  }
});

// Shared dictionary terms (used across all users)
app.get('/make-server-a0d800ba/dictionary', async (c) => {
  try {
    const terms = await kv.get('shared:dictionary');
    return c.json({ terms: Array.isArray(terms) ? terms : null });
  } catch (error) {
    console.log('Error loading dictionary:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

app.post('/make-server-a0d800ba/dictionary', async (c) => {
  try {
    const { terms } = await c.req.json();
    if (!Array.isArray(terms)) return c.json({ error: 'terms must be an array' }, 400);
    await kv.set('shared:dictionary', terms);
    return c.json({ success: true });
  } catch (error) {
    console.log('Error saving dictionary:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

// Health check
app.get('/make-server-a0d800ba/health', (c) => {
  return c.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Clean up dummy sessions (one-time utility endpoint)
app.delete('/make-server-a0d800ba/cleanup-dummy-sessions', async (c) => {
  try {
    console.log('Starting cleanup of dummy and empty sessions...');
    const sessions = await kv.getByPrefix('session:');
    let deletedCount = 0;

    // Delete sessions with specific dummy titles, old timestamps, or completely empty sessions
    for (const session of sessions) {
      if (session.title === '2025/08/17 09:15' || 
          session.title === '2025/08/17 08:30' ||
          session.title === '2025/1/12 15:30' ||
          session.title === '2025/1/12 14:15' ||
          session.title === '2025/1/12 16:45' ||
          // Also check for any session that looks like a dummy with no real data
          (session.inputs && session.inputs.length === 0 && 
           session.nodes && session.nodes.length === 0 &&
           session.title.match(/^\d{4}\/\d{1,2}\/\d{1,2}\s\d{2}:\d{2}$/)) ||
          // Delete completely empty sessions (no inputs AND no nodes)
          ((!session.inputs || session.inputs.length === 0) && 
           (!session.nodes || session.nodes.length === 0))) {
        await kv.del(`session:${session.id}`);
        deletedCount++;
        console.log(`Deleted empty/dummy session: ${session.title} (ID: ${session.id})`);
      }
    }

    console.log(`Cleanup completed. Deleted ${deletedCount} dummy sessions.`);
    return c.json({ success: true, deletedCount });

  } catch (error) {
    console.log('Error during cleanup:', error);
    return c.json({ error: 'Internal server error during cleanup' }, 500);
  }
});

export default {
  fetch: app.fetch,
};

Deno.serve(app.fetch);