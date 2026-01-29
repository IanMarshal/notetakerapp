import React, { useState, useEffect } from 'react';
import { Database, Table, Play, Trash2, Plus, RefreshCw } from 'lucide-react';

// Simple RDBMS Implementation
class Column {
  constructor(name, type, constraints = {}) {
    this.name = name;
    this.type = type; // 'INTEGER', 'TEXT', 'REAL', 'BOOLEAN'
    this.primaryKey = constraints.primaryKey || false;
    this.unique = constraints.unique || false;
    this.notNull = constraints.notNull || false;
  }
}

class Index {
  constructor(columnName) {
    this.columnName = columnName;
    this.map = new Map();
  }

  insert(value, rowId) {
    if (!this.map.has(value)) {
      this.map.set(value, []);
    }
    this.map.get(value).push(rowId);
  }

  delete(value, rowId) {
    const rowIds = this.map.get(value);
    if (rowIds) {
      const idx = rowIds.indexOf(rowId);
      if (idx > -1) rowIds.splice(idx, 1);
      if (rowIds.length === 0) this.map.delete(value);
    }
  }

  find(value) {
    return this.map.get(value) || [];
  }
}

class DBTable {
  constructor(name, columns) {
    this.name = name;
    this.columns = columns;
    this.rows = [];
    this.nextId = 1;
    this.indexes = new Map();
    this.primaryKeyCol = columns.find(c => c.primaryKey);
    
    // Create indexes for primary and unique columns
    columns.forEach(col => {
      if (col.primaryKey || col.unique) {
        this.indexes.set(col.name, new Index(col.name));
      }
    });
  }

  validateRow(row, isUpdate = false) {
    for (const col of this.columns) {
      const value = row[col.name];
      
      if (col.notNull && (value === null || value === undefined) && !isUpdate) {
        throw new Error(`Column ${col.name} cannot be null`);
      }
      
      if (value !== null && value !== undefined) {
        // Type validation
        if (col.type === 'INTEGER' && !Number.isInteger(value)) {
          throw new Error(`Column ${col.name} must be an integer`);
        }
        if (col.type === 'REAL' && typeof value !== 'number') {
          throw new Error(`Column ${col.name} must be a number`);
        }
        if (col.type === 'TEXT' && typeof value !== 'string') {
          throw new Error(`Column ${col.name} must be text`);
        }
        if (col.type === 'BOOLEAN' && typeof value !== 'boolean') {
          throw new Error(`Column ${col.name} must be boolean`);
        }
      }
    }
  }

  insert(row) {
    this.validateRow(row);
    
    // Check unique constraints
    for (const col of this.columns) {
      if ((col.primaryKey || col.unique) && row[col.name] !== undefined) {
        const index = this.indexes.get(col.name);
        if (index && index.find(row[col.name]).length > 0) {
          throw new Error(`Duplicate value for ${col.unique ? 'unique' : 'primary key'} column ${col.name}`);
        }
      }
    }
    
    const newRow = { _rowId: this.nextId++, ...row };
    this.rows.push(newRow);
    
    // Update indexes
    for (const [colName, index] of this.indexes) {
      if (newRow[colName] !== undefined) {
        index.insert(newRow[colName], newRow._rowId);
      }
    }
    
    return newRow;
  }

  select(condition = null, columns = null) {
    let results = condition ? this.rows.filter(condition) : [...this.rows];
    
    if (columns) {
      results = results.map(row => {
        const filtered = {};
        columns.forEach(col => {
          if (row.hasOwnProperty(col)) filtered[col] = row[col];
        });
        return filtered;
      });
    }
    
    return results;
  }

  update(condition, updates) {
    const rowsToUpdate = this.rows.filter(condition);
    
    rowsToUpdate.forEach(row => {
      // Remove old index entries
      for (const [colName, index] of this.indexes) {
        if (updates.hasOwnProperty(colName) && row[colName] !== undefined) {
          index.delete(row[colName], row._rowId);
        }
      }
      
      // Apply updates
      Object.assign(row, updates);
      
      // Add new index entries
      for (const [colName, index] of this.indexes) {
        if (updates.hasOwnProperty(colName) && row[colName] !== undefined) {
          index.insert(row[colName], row._rowId);
        }
      }
    });
    
    return rowsToUpdate.length;
  }

  delete(condition) {
    const rowsToDelete = this.rows.filter(condition);
    
    rowsToDelete.forEach(row => {
      // Remove from indexes
      for (const [colName, index] of this.indexes) {
        if (row[colName] !== undefined) {
          index.delete(row[colName], row._rowId);
        }
      }
      
      // Remove from rows
      const idx = this.rows.indexOf(row);
      if (idx > -1) this.rows.splice(idx, 1);
    });
    
    return rowsToDelete.length;
  }
}

class SimpleRDBMS {
  constructor() {
    this.tables = new Map();
  }

  createTable(name, columns) {
    if (this.tables.has(name)) {
      throw new Error(`Table ${name} already exists`);
    }
    const table = new DBTable(name, columns);
    this.tables.set(name, table);
    return table;
  }

  dropTable(name) {
    if (!this.tables.has(name)) {
      throw new Error(`Table ${name} does not exist`);
    }
    this.tables.delete(name);
  }

  getTable(name) {
    const table = this.tables.get(name);
    if (!table) {
      throw new Error(`Table ${name} does not exist`);
    }
    return table;
  }

  executeSQL(sql) {
    sql = sql.trim();
    
    // CREATE TABLE
    const createMatch = sql.match(/CREATE TABLE (\w+) \((.*)\)/i);
    if (createMatch) {
      const tableName = createMatch[1];
      const colDefs = createMatch[2].split(',').map(s => s.trim());
      const columns = colDefs.map(def => {
        const parts = def.split(/\s+/);
        const name = parts[0];
        const type = parts[1];
        const constraints = {
          primaryKey: def.toUpperCase().includes('PRIMARY KEY'),
          unique: def.toUpperCase().includes('UNIQUE'),
          notNull: def.toUpperCase().includes('NOT NULL')
        };
        return new Column(name, type, constraints);
      });
      this.createTable(tableName, columns);
      return { message: `Table ${tableName} created` };
    }

    // INSERT
    const insertMatch = sql.match(/INSERT INTO (\w+) \((.*?)\) VALUES \((.*?)\)/i);
    if (insertMatch) {
      const tableName = insertMatch[1];
      const columns = insertMatch[2].split(',').map(s => s.trim());
      const values = insertMatch[3].split(',').map(s => {
        s = s.trim();
        if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1);
        if (s.toLowerCase() === 'true') return true;
        if (s.toLowerCase() === 'false') return false;
        if (s.toLowerCase() === 'null') return null;
        return Number(s);
      });
      
      const row = {};
      columns.forEach((col, i) => row[col] = values[i]);
      
      const table = this.getTable(tableName);
      const inserted = table.insert(row);
      return { message: 'Row inserted', data: inserted };
    }

    // SELECT
    const selectMatch = sql.match(/SELECT (.*?) FROM (\w+)(?: WHERE (.*))?/i);
    if (selectMatch) {
      const colList = selectMatch[1].trim();
      const tableName = selectMatch[2];
      const whereClause = selectMatch[3];
      
      const table = this.getTable(tableName);
      const columns = colList === '*' ? null : colList.split(',').map(s => s.trim());
      
      let condition = null;
      if (whereClause) {
        condition = row => {
          const match = whereClause.match(/(\w+)\s*=\s*(.+)/);
          if (match) {
            let value = match[2].trim();
            if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
            else if (!isNaN(value)) value = Number(value);
            return row[match[1]] == value;
          }
          return true;
        };
      }
      
      const results = table.select(condition, columns);
      return { message: `${results.length} rows`, data: results };
    }

    // UPDATE
    const updateMatch = sql.match(/UPDATE (\w+) SET (.*?) WHERE (.*)/i);
    if (updateMatch) {
      const tableName = updateMatch[1];
      const setClause = updateMatch[2];
      const whereClause = updateMatch[3];
      
      const updates = {};
      setClause.split(',').forEach(part => {
        const [col, val] = part.split('=').map(s => s.trim());
        let value = val;
        if (val.startsWith("'") && val.endsWith("'")) value = val.slice(1, -1);
        else if (!isNaN(val)) value = Number(val);
        updates[col] = value;
      });
      
      const condition = row => {
        const match = whereClause.match(/(\w+)\s*=\s*(.+)/);
        if (match) {
          let value = match[2].trim();
          if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
          else if (!isNaN(value)) value = Number(value);
          return row[match[1]] == value;
        }
        return false;
      };
      
      const table = this.getTable(tableName);
      const count = table.update(condition, updates);
      return { message: `${count} rows updated` };
    }

    // DELETE
    const deleteMatch = sql.match(/DELETE FROM (\w+) WHERE (.*)/i);
    if (deleteMatch) {
      const tableName = deleteMatch[1];
      const whereClause = deleteMatch[2];
      
      const condition = row => {
        const match = whereClause.match(/(\w+)\s*=\s*(.+)/);
        if (match) {
          let value = match[2].trim();
          if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
          else if (!isNaN(value)) value = Number(value);
          return row[match[1]] == value;
        }
        return false;
      };
      
      const table = this.getTable(tableName);
      const count = table.delete(condition);
      return { message: `${count} rows deleted` };
    }

    // JOIN
    const joinMatch = sql.match(/SELECT (.*?) FROM (\w+) (?:INNER )?JOIN (\w+) ON (\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)/i);
    if (joinMatch) {
      const colList = joinMatch[1];
      const table1Name = joinMatch[2];
      const table2Name = joinMatch[3];
      const joinTable1 = joinMatch[4];
      const joinCol1 = joinMatch[5];
      const joinTable2 = joinMatch[6];
      const joinCol2 = joinMatch[7];
      
      const table1 = this.getTable(table1Name);
      const table2 = this.getTable(table2Name);
      
      const results = [];
      table1.rows.forEach(row1 => {
        table2.rows.forEach(row2 => {
          if (row1[joinCol1] === row2[joinCol2]) {
            const joined = { ...row1, ...row2 };
            results.push(joined);
          }
        });
      });
      
      return { message: `${results.length} rows`, data: results };
    }

    throw new Error('Invalid SQL syntax');
  }
}

// Task Manager Web App
function TaskManagerApp() {
  const [db] = useState(() => {
    const database = new SimpleRDBMS();
    // Initialize schema
    database.executeSQL(`CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, status TEXT, created_at INTEGER)`);
    database.executeSQL(`CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL)`);
    database.executeSQL(`CREATE TABLE task_tags (task_id INTEGER, tag_id INTEGER)`);
    return database;
  });

  const [tasks, setTasks] = useState([]);
  const [tags, setTags] = useState([]);
  const [newTask, setNewTask] = useState({ title: '', description: '', status: 'todo' });
  const [newTag, setNewTag] = useState('');
  const [sqlQuery, setSqlQuery] = useState('');
  const [sqlResult, setSqlResult] = useState(null);
  const [activeTab, setActiveTab] = useState('app');

  const loadData = () => {
    const taskResults = db.executeSQL('SELECT * FROM tasks');
    setTasks(taskResults.data || []);
    
    const tagResults = db.executeSQL('SELECT * FROM tags');
    setTags(tagResults.data || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const createTask = () => {
    if (!newTask.title.trim()) return;
    
    const id = Date.now();
    db.executeSQL(`INSERT INTO tasks (id, title, description, status, created_at) VALUES (${id}, '${newTask.title}', '${newTask.description}', '${newTask.status}', ${Date.now()})`);
    
    setNewTask({ title: '', description: '', status: 'todo' });
    loadData();
  };

  const updateTaskStatus = (id, newStatus) => {
    db.executeSQL(`UPDATE tasks SET status = '${newStatus}' WHERE id = ${id}`);
    loadData();
  };

  const deleteTask = (id) => {
    db.executeSQL(`DELETE FROM tasks WHERE id = ${id}`);
    db.executeSQL(`DELETE FROM task_tags WHERE task_id = ${id}`);
    loadData();
  };

  const createTag = () => {
    if (!newTag.trim()) return;
    
    try {
      const id = Date.now();
      db.executeSQL(`INSERT INTO tags (id, name) VALUES (${id}, '${newTag}')`);
      setNewTag('');
      loadData();
    } catch (e) {
      alert(e.message);
    }
  };

  const executeCustomSQL = () => {
    try {
      const result = db.executeSQL(sqlQuery);
      setSqlResult(result);
      loadData();
    } catch (e) {
      setSqlResult({ error: e.message });
    }
  };

  const statusColors = {
    todo: 'bg-gray-100 text-gray-700',
    'in-progress': 'bg-blue-100 text-blue-700',
    done: 'bg-green-100 text-green-700'
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-4">
      <div className="max-w-6xl mx-auto">
        <div className="bg-white rounded-lg shadow-lg p-6 mb-6">
          <div className="flex items-center gap-3 mb-4">
            <Database className="w-8 h-8 text-blue-600" />
            <h1 className="text-3xl font-bold text-gray-800">Simple RDBMS Demo</h1>
          </div>
          
          <div className="flex gap-2 mb-6">
            <button
              onClick={() => setActiveTab('app')}
              className={`px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'app' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Task Manager App
            </button>
            <button
              onClick={() => setActiveTab('repl')}
              className={`px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'repl' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              SQL REPL
            </button>
          </div>

          {activeTab === 'app' ? (
            <div className="space-y-6">
              {/* Create Task */}
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg p-4 border border-blue-100">
                <h2 className="text-xl font-semibold mb-3 text-gray-800">Create New Task</h2>
                <div className="space-y-3">
                  <input
                    type="text"
                    placeholder="Task title"
                    value={newTask.title}
                    onChange={e => setNewTask({ ...newTask, title: e.target.value })}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <input
                    type="text"
                    placeholder="Description"
                    value={newTask.description}
                    onChange={e => setNewTask({ ...newTask, description: e.target.value })}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <div className="flex gap-2">
                    <select
                      value={newTask.status}
                      onChange={e => setNewTask({ ...newTask, status: e.target.value })}
                      className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    >
                      <option value="todo">To Do</option>
                      <option value="in-progress">In Progress</option>
                      <option value="done">Done</option>
                    </select>
                    <button
                      onClick={createTask}
                      className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4" />
                      Add Task
                    </button>
                  </div>
                </div>
              </div>

              {/* Task List */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xl font-semibold text-gray-800">Tasks ({tasks.length})</h2>
                  <button
                    onClick={loadData}
                    className="p-2 hover:bg-gray-100 rounded-lg transition"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {tasks.map(task => (
                    <div key={task._rowId} className="bg-white border border-gray-200 rounded-lg p-4 hover:shadow-md transition">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <h3 className="font-semibold text-lg text-gray-800">{task.title}</h3>
                          {task.description && (
                            <p className="text-gray-600 mt-1">{task.description}</p>
                          )}
                          <div className="mt-2 flex items-center gap-2">
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusColors[task.status]}`}>
                              {task.status}
                            </span>
                          </div>
                        </div>
                        <div className="flex gap-2 ml-4">
                          <select
                            value={task.status}
                            onChange={e => updateTaskStatus(task.id, e.target.value)}
                            className="px-3 py-1 text-sm border border-gray-300 rounded-lg"
                          >
                            <option value="todo">To Do</option>
                            <option value="in-progress">In Progress</option>
                            <option value="done">Done</option>
                          </select>
                          <button
                            onClick={() => deleteTask(task.id)}
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {tasks.length === 0 && (
                    <div className="text-center py-8 text-gray-500">
                      No tasks yet. Create one above!
                    </div>
                  )}
                </div>
              </div>

              {/* Tags */}
              <div className="bg-gradient-to-r from-purple-50 to-pink-50 rounded-lg p-4 border border-purple-100">
                <h2 className="text-xl font-semibold mb-3 text-gray-800">Tags (Unique Constraint Demo)</h2>
                <div className="flex gap-2 mb-3">
                  <input
                    type="text"
                    placeholder="New tag name"
                    value={newTag}
                    onChange={e => setNewTag(e.target.value)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                  />
                  <button
                    onClick={createTag}
                    className="px-6 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    Add Tag
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {tags.map(tag => (
                    <span key={tag._rowId} className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-sm font-medium">
                      {tag.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-gray-900 rounded-lg p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Table className="w-5 h-5 text-green-400" />
                  <h2 className="text-lg font-semibold text-white">SQL REPL</h2>
                </div>
                <textarea
                  value={sqlQuery}
                  onChange={e => setSqlQuery(e.target.value)}
                  placeholder="Enter SQL query (e.g., SELECT * FROM tasks)"
                  className="w-full h-32 px-4 py-2 bg-gray-800 text-green-400 font-mono rounded-lg border border-gray-700 focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
                <button
                  onClick={executeCustomSQL}
                  className="mt-2 px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  Execute
                </button>
              </div>

              {sqlResult && (
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <h3 className="font-semibold mb-2 text-gray-800">Result:</h3>
                  {sqlResult.error ? (
                    <div className="text-red-600 font-mono text-sm">{sqlResult.error}</div>
                  ) : (
                    <div>
                      <div className="text-green-600 font-medium mb-2">{sqlResult.message}</div>
                      {sqlResult.data && (
                        <pre className="bg-gray-50 p-3 rounded border border-gray-200 overflow-x-auto text-sm">
                          {JSON.stringify(sqlResult.data, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <h3 className="font-semibold mb-2 text-blue-900">Example Queries:</h3>
                <div className="space-y-1 text-sm font-mono text-blue-800">
                  <div>SELECT * FROM tasks</div>
                  <div>SELECT title, status FROM tasks WHERE status = 'done'</div>
                  <div>UPDATE tasks SET status = 'done' WHERE id = 1</div>
                  <div>DELETE FROM tasks WHERE status = 'done'</div>
                  <div>SELECT * FROM tasks JOIN task_tags ON tasks.id = task_tags.task_id</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow-lg p-6">
          <h2 className="text-xl font-semibold mb-3 text-gray-800">Features Implemented</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">Data Types</div>
                <div className="text-sm text-gray-600">INTEGER, TEXT, REAL, BOOLEAN</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">Constraints</div>
                <div className="text-sm text-gray-600">PRIMARY KEY, UNIQUE, NOT NULL</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">CRUD Operations</div>
                <div className="text-sm text-gray-600">CREATE, SELECT, UPDATE, DELETE</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">Indexing</div>
                <div className="text-sm text-gray-600">Automatic for PRIMARY/UNIQUE keys</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">Joins</div>
                <div className="text-sm text-gray-600">INNER JOIN support</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-2 h-2 bg-green-500 rounded-full mt-2"></div>
              <div>
                <div className="font-medium">SQL Interface</div>
                <div className="text-sm text-gray-600">Interactive REPL mode</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
export default function NotetakerApp() { ... }

export default TaskManagerApp;