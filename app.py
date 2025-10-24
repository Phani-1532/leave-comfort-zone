import os
from datetime import datetime, timedelta
import calendar
from flask import Flask, request, jsonify, render_template, send_from_directory, redirect, url_for
from flask_cors import CORS
from pymongo import MongoClient
from bson.objectid import ObjectId
from dotenv import load_dotenv
from werkzeug.security import generate_password_hash, check_password_hash
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required, JWTManager

# Load environment variables from .env file
load_dotenv()

app = Flask(__name__, static_folder='static', static_url_path='/static')
# --- JWT Configuration ---
app.config["JWT_SECRET_KEY"] = os.getenv("JWT_SECRET_KEY", "a-strong-default-secret-key-for-dev") # Change this in production!
jwt = JWTManager(app)

# Allow requests from your frontend (adjust origin in production)
CORS(app, resources={r"/api/*": {"origins": "http://127.0.0.1:5001"}}) # Allow requests from the same origin

# --- Database Connection ---
MONGO_URI = os.getenv('MONGO_URI')
if not MONGO_URI:
    raise ValueError("MONGO_URI not found in .env file")

client = MongoClient(MONGO_URI)
db = client.comfort_zone_db # Your database name

# --- Helper Functions ---
def serialize_doc(doc):
    """Converts MongoDB ObjectId to string for JSON serialization."""
    if doc:
        doc['_id'] = str(doc['_id'])
        if 'userId' in doc:
            doc['userId'] = str(doc['userId'])
    return doc

def get_date_range(period_type, date=None):
    """
    Calculates start and end dates for a given period type (daily, weekly, monthly).
    Returns (current_start, current_end, previous_start, previous_end).
    """
    if date is None:
        date = datetime.utcnow()

    if period_type == 'daily':
        current_start = date.replace(hour=0, minute=0, second=0, microsecond=0)
        current_end = date.replace(hour=23, minute=59, second=59, microsecond=999999)
        previous_start = current_start - timedelta(days=1)
        previous_end = current_end - timedelta(days=1)
    elif period_type == 'weekly':
        # Monday as the start of the week
        current_start = date - timedelta(days=date.weekday())
        current_start = current_start.replace(hour=0, minute=0, second=0, microsecond=0)
        current_end = (current_start + timedelta(weeks=1)) - timedelta(microseconds=1)
        previous_start = current_start - timedelta(weeks=1)
        previous_end = current_end - timedelta(weeks=1)
    elif period_type == 'monthly':
        current_start = date.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        _, num_days = calendar.monthrange(date.year, date.month)
        current_end = current_start.replace(day=num_days, hour=23, minute=59, second=59, microsecond=999999)

        previous_month_end = current_start - timedelta(microseconds=1)
        previous_start = previous_month_end.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        previous_end = previous_month_end
    else:
        raise ValueError("Invalid period_type")

    return current_start, current_end, previous_start, previous_end

def calculate_period_score(user_id, start_date, end_date):
    """Calculates the total pushScore for completed tasks within a date range."""
    completed_tasks = db.tasks.find({
        "userId": user_id,
        "status": "completed",
        "completedAt": {"$gte": start_date, "$lte": end_date}
    })
    return sum(task['pushScore'] for task in completed_tasks)

def calculate_period_goal(user_id, start_date, end_date):
    """Calculates the total pushScore for all tasks scheduled within a date range."""
    scheduled_tasks = db.tasks.find({
        "userId": user_id,
        "scheduledFor": {"$gte": start_date, "$lte": end_date}
    })
    # Use .get() for safety in case a task somehow lacks a pushScore
    return sum(task.get('pushScore', 0) for task in scheduled_tasks)

# --- Authentication API Routes ---

@app.route('/api/auth/signup', methods=['POST'])
def signup():
    """Registers a new user."""
    try:
        data = request.get_json()
        email = data.get('email')
        password = data.get('password')

        if not email or not password:
            return jsonify({"error": "Email and password are required"}), 400

        # Check if user already exists
        if db.users.find_one({"email": email}):
            return jsonify({"error": "User with this email already exists"}), 409 # 409 Conflict

        # Hash the password for security
        hashed_password = generate_password_hash(password)

        user_document = {
            "email": email,
            "passwordHash": hashed_password,
            "createdAt": datetime.utcnow()
        }
        db.users.insert_one(user_document)

        return jsonify({"message": "User created successfully"}), 201

    except Exception as e:
        print(f"Error during signup: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/auth/login', methods=['POST'])
def login():
    """Logs in a user and returns an access token."""
    try:
        data = request.get_json()
        email = data.get('email')
        password = data.get('password')

        if not email or not password:
            return jsonify({"error": "Email and password are required"}), 400

        user = db.users.find_one({"email": email})

        # Check if user exists and password is correct
        if user and check_password_hash(user['passwordHash'], password):
            # Create a JWT token. We'll use the user's ID (as a string) as the identity.
            access_token = create_access_token(identity=str(user['_id']))
            return jsonify(access_token=access_token), 200
        else:
            return jsonify({"error": "Invalid email or password"}), 401 # 401 Unauthorized

    except Exception as e:
        print(f"Error during login: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500


# --- Task API Routes (Now Protected) ---

@app.route('/api/tasks', methods=['POST'])
@jwt_required()
def create_task():
    """Creates a new task."""
    try:
        current_user_id = get_jwt_identity()

        data = request.get_json()
        if not data or 'title' not in data or 'pushScore' not in data:
            return jsonify({"error": "Missing title or pushScore"}), 400
        
        title = data.get('title')
        push_score = data.get('pushScore')
        scheduled_for_str = data.get('scheduledFor') # e.g., "2024-12-25"

        if not isinstance(push_score, int) or not (1 <= push_score <= 10):
            return jsonify({"error": "pushScore must be an integer between 1 and 10"}), 400

        scheduled_for_date = None
        if scheduled_for_str:
            try:
                # Set time to the beginning of the day in UTC
                scheduled_for_date = datetime.strptime(scheduled_for_str, '%Y-%m-%d')
            except ValueError:
                return jsonify({"error": "Invalid date format for scheduledFor. Use YYYY-MM-DD."}), 400

        task_document = {
            "userId": ObjectId(current_user_id),
            "title": title,
            "description": data.get('description', ''),
            "pushScore": push_score,
            "status": "pending",
            "createdAt": datetime.utcnow(),
            "completedAt": None,
            "scheduledFor": scheduled_for_date
        }

        result = db.tasks.insert_one(task_document)
        task_document['_id'] = str(result.inserted_id)
        task_document['userId'] = str(task_document['userId'])
        return jsonify(task_document), 201

    except Exception as e:
        print(f"Error creating task: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/tasks', methods=['GET'])
@jwt_required()
def get_tasks():
    """Retrieves all pending tasks for the logged-in user."""
    try:
        current_user_id = get_jwt_identity()
        query = {
            "userId": ObjectId(current_user_id)
        }

        # By default, only show pending tasks unless a specific month is requested
        # This keeps the "Unscheduled" view clean.
        query["status"] = "pending"

        # Check for month/year filtering
        year = request.args.get('year', type=int)
        month = request.args.get('month', type=int) # 1-indexed month

        if year and month:
            # Get start and end of the specified month
            start_of_month = datetime(year, month, 1)
            _, num_days = calendar.monthrange(year, month)
            end_of_month = datetime(year, month, num_days, 23, 59, 59)
            # For a monthly view, show both pending and completed tasks within that month
            query.pop("status") # Remove the default pending status filter
            query["scheduledFor"] = {"$gte": start_of_month, "$lte": end_of_month}

        tasks = list(db.tasks.find(query).sort("scheduledFor", 1))
        return jsonify([serialize_doc(task) for task in tasks]), 200
    except Exception as e:
        print(f"Error getting tasks: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/tasks/<task_id>', methods=['PUT'])
@jwt_required()
def update_task(task_id):
    """Updates a task's title and/or pushScore."""
    try:
        current_user_id = get_jwt_identity()
        data = request.get_json()

        update_fields = {}
        if 'title' in data:
            title = data.get('title')
            if not title or not isinstance(title, str):
                return jsonify({"error": "Title must be a non-empty string"}), 400
            update_fields['title'] = title

        if 'pushScore' in data:
            push_score = data.get('pushScore')
            if not isinstance(push_score, int) or not (1 <= push_score <= 10):
                return jsonify({"error": "pushScore must be an integer between 1 and 10"}), 400
            update_fields['pushScore'] = push_score

        if not update_fields:
            return jsonify({"error": "No fields to update provided"}), 400

        result = db.tasks.update_one(
            {"_id": ObjectId(task_id), "userId": ObjectId(current_user_id)},
            {"$set": update_fields}
        )

        if result.matched_count == 0:
            return jsonify({"error": "Task not found or not authorized"}), 404
        return jsonify({"message": "Task updated successfully"}), 200
    except Exception as e:
        print(f"Error updating task {task_id}: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/tasks/<task_id>/complete', methods=['PUT'])
@jwt_required()
def complete_task(task_id):
    """Marks a task as completed."""
    try:
        current_user_id = get_jwt_identity()
        result = db.tasks.update_one(
            {"_id": ObjectId(task_id), "userId": ObjectId(current_user_id)},
            {"$set": {"status": "completed", "completedAt": datetime.utcnow()}}
        )
        if result.matched_count == 0:
            return jsonify({"error": "Task not found or not authorized"}), 404
        return jsonify({"message": "Task completed successfully"}), 200
    except Exception as e:
        print(f"Error completing task {task_id}: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/tasks/<task_id>', methods=['DELETE'])
@jwt_required()
def delete_task(task_id):
    """Deletes a task."""
    try:
        current_user_id = get_jwt_identity()
        result = db.tasks.delete_one({"_id": ObjectId(task_id), "userId": ObjectId(current_user_id)})
        if result.deleted_count == 0:
            return jsonify({"error": "Task not found or not authorized"}), 404
        return jsonify({"message": "Task deleted successfully"}), 200
    except Exception as e:
        print(f"Error deleting task {task_id}: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/tasks/completed', methods=['GET'])
@jwt_required()
def get_completed_tasks_by_year():
    """Retrieves all completed tasks for a given year for the logged-in user."""
    try:
        current_user_id = get_jwt_identity()
        year = request.args.get('year', default=datetime.utcnow().year, type=int)

        start_of_year = datetime(year, 1, 1)
        end_of_year = datetime(year, 12, 31, 23, 59, 59)

        tasks = list(db.tasks.find({
            "userId": ObjectId(current_user_id),
            "status": "completed",
            "completedAt": {"$gte": start_of_year, "$lte": end_of_year}
        }).sort("completedAt", 1))
        return jsonify([serialize_doc(task) for task in tasks]), 200
    except Exception as e:
        print(f"Error getting completed tasks: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/progress', methods=['GET'])
@jwt_required()
def get_progress():
    """
    Calculates and returns progress for daily, weekly, and monthly periods.
    Compares current period to previous period.
    """
    try:
        current_user_id = get_jwt_identity()

        progress_data = {}
        periods = ['daily', 'weekly', 'monthly']

        for period in periods:
            current_start, current_end, previous_start, previous_end = get_date_range(period)

            current_score = calculate_period_score(ObjectId(current_user_id), current_start, current_end)
            previous_score = calculate_period_score(ObjectId(current_user_id), previous_start, previous_end)

            # Dynamically calculate the goal based on scheduled tasks for the period
            goal = calculate_period_goal(ObjectId(current_user_id), current_start, current_end)
            current_percentage = (current_score / goal * 100) if goal > 0 else 0

            comparison_percentage = 0
            if previous_score > 0:
                comparison_percentage = ((current_score - previous_score) / previous_score) * 100
            elif current_score > 0:
                comparison_percentage = 100 # If previous was 0, any score is a 100% increase

            progress_data[period] = {
                "currentScore": current_score,
                "previousScore": previous_score,
                "goal": goal,
                "currentPercentage": round(current_percentage, 2),
                "comparisonPercentage": round(comparison_percentage, 2)
            }
        
        return jsonify(progress_data), 200

    except Exception as e:
        print(f"Error getting progress: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/progress/chart-data', methods=['GET'])
@jwt_required()
def get_chart_data():
    """
    Provides aggregated data suitable for rendering charts on the dashboard.
    """
    try:
        current_user_id = ObjectId(get_jwt_identity())
        now = datetime.utcnow()

        # --- Monthly data for the current year ---
        start_of_year = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        end_of_year = now.replace(month=12, day=31, hour=23, minute=59, second=59, microsecond=999999)

        monthly_scores = [0] * 12 # Initialize scores for 12 months

        completed_tasks_year = db.tasks.find({
            "userId": current_user_id,
            "status": "completed",
            "completedAt": {"$gte": start_of_year, "$lte": end_of_year}
        })

        for task in completed_tasks_year:
            month_index = task['completedAt'].month - 1 # 0-indexed month
            monthly_scores[month_index] += task['pushScore']

        # --- Daily data for the last 30 days ---
        date_30_days_ago = now - timedelta(days=30)
        daily_labels = [(now - timedelta(days=i)).strftime('%Y-%m-%d') for i in range(29, -1, -1)]
        daily_scores_map = {label: 0 for label in daily_labels}

        completed_tasks_30_days = db.tasks.find({
            "userId": current_user_id,
            "status": "completed",
            "completedAt": {"$gte": date_30_days_ago}
        })

        for task in completed_tasks_30_days:
            day_str = task['completedAt'].strftime('%Y-%m-%d')
            if day_str in daily_scores_map:
                daily_scores_map[day_str] += task['pushScore']

        return jsonify({
            "monthly": {"labels": calendar.month_abbr[1:], "data": monthly_scores},
            "daily": {"labels": daily_labels, "data": list(daily_scores_map.values())}
        }), 200
    except Exception as e:
        print(f"Error getting chart data: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

@app.route('/api/progress/stats', methods=['GET'])
@jwt_required()
def get_detailed_stats():
    """Calculates and returns all-time statistics like average score and busiest day."""
    try:
        current_user_id = ObjectId(get_jwt_identity())

        # 1. Average Push Score (all-time for completed tasks)
        avg_score_pipeline = [
            {"$match": {"userId": current_user_id, "status": "completed"}},
            {"$group": {"_id": None, "averageScore": {"$avg": "$pushScore"}}}
        ]
        avg_result = list(db.tasks.aggregate(avg_score_pipeline))
        average_push_score = avg_result[0]['averageScore'] if avg_result and 'averageScore' in avg_result[0] else 0

        # 2. Busiest Day of the Week (all-time for completed tasks)
        busiest_day_pipeline = [
            {"$match": {"userId": current_user_id, "status": "completed", "completedAt": {"$ne": None}}},
            # Project the day of the week. MongoDB's $dayOfWeek is 1=Sun, 7=Sat.
            {"$project": {"dayOfWeek": {"$dayOfWeek": "$completedAt"}}},
            {"$group": {"_id": "$dayOfWeek", "count": {"$sum": 1}}},
            {"$sort": {"count": -1}},
            {"$limit": 1}
        ]
        busiest_day_result = list(db.tasks.aggregate(busiest_day_pipeline))
        
        busiest_day_str = "N/A"
        if busiest_day_result:
            # Day mapping: Sunday=1, Monday=2, ..., Saturday=7
            day_map = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
            busiest_day_index = busiest_day_result[0]['_id'] - 1
            busiest_day_str = day_map[busiest_day_index]

        return jsonify({
            "averagePushScore": round(average_push_score, 2),
            "busiestDay": busiest_day_str
        }), 200
    except Exception as e:
        print(f"Error getting detailed stats: {e}")
        return jsonify({"error": "An internal server error occurred"}), 500

# --- Serve Frontend ---
@app.route('/')
def index():
    """
    Serves the main index.html file. Client-side JS will handle auth checks.
    """
    return render_template('index.html')

@app.route('/dashboard')
@jwt_required(optional=True) # Use optional to handle redirect in JS
def dashboard_page():
    """Serves the main dashboard page."""
    return render_template('dashboard.html')

@app.route('/calendar')
@jwt_required(optional=True) # Use optional to handle redirect in JS
def calendar_page():
    """Serves the activity calendar page."""
    return render_template('calendar.html') # This now correctly serves the new file

@app.route('/login')
def login_page():
    return render_template('login.html')

@app.route('/signup')
def signup_page():
    return render_template('signup.html')

if __name__ == '__main__':
    # Get port from environment variable or default to 5001 for local development
    port = int(os.environ.get("PORT", 5001))
    # Bind to 0.0.0.0 to be accessible in containerized environments (like Render)
    # Set debug=False for production environments
    app.run(host='0.0.0.0', port=port, debug=(port == 5001))
